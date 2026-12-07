import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { deficiencies, documents, franchisees, locations, submissionLocations, submissions } from "@/db/schema";
import { db } from "./db";
import { recordAudit } from "./audit";
import { checkCompliance, fingerprint, type Evidence, type Finding } from "./compliance";
import { loadRuleSets } from "./requirements-db";
import { resolveRequirements, type RuleSet } from "./requirements";
import type { StoredExtraction } from "./reading/types";

const todayUtc = () => new Date().toISOString().slice(0, 10);

// Accepted readings for one location, from every accepted upload covering it.
// `latestAcceptedAt` is when the newest accepted upload was accepted.
async function evidenceFor(locationId: string): Promise<Evidence & { latestAcceptedAt: Date | null }> {
  const rows = await db
    .select({ extraction: documents.extraction, uploadedAt: submissions.createdAt, reviewedAt: submissions.reviewedAt })
    .from(submissionLocations)
    .innerJoin(submissions, eq(submissionLocations.submissionId, submissions.id))
    .innerJoin(documents, eq(documents.submissionId, submissions.id))
    .where(and(eq(submissionLocations.locationId, locationId), eq(submissions.status, "READY")));
  const ev: Evidence & { latestAcceptedAt: Date | null } = { certificates: [], endorsements: [], latestAcceptedAt: null };
  for (const r of rows) {
    const acceptedAt = r.reviewedAt && r.reviewedAt > r.uploadedAt ? r.reviewedAt : r.uploadedAt;
    if (!ev.latestAcceptedAt || acceptedAt > ev.latestAcceptedAt) ev.latestAcceptedAt = acceptedAt;
    const x = r.extraction as StoredExtraction | null;
    if (!x?.ok) continue;
    if (x.kind === "CERTIFICATE") ev.certificates.push({ data: x.data, uploadedAt: r.uploadedAt });
    else ev.endorsements.push({ data: x.data, uploadedAt: r.uploadedAt });
  }
  return ev;
}

export type RecheckResult = { added: number; resolved: number };

// Re-checks every location of one franchisee and brings its deficiency rows
// up to date: new problems are added as OPEN, problems no longer found are
// RESOLVED, and existing ones keep the franchisor's decision.
export async function recheckFranchisee(franchiseeId: string, sets?: RuleSet[]): Promise<RecheckResult> {
  const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, franchiseeId) });
  if (!f || !f.active) return { added: 0, resolved: 0 };
  const ruleSets = sets ?? (await loadRuleSets(f.franchisorId));
  const locs = await db.select().from(locations).where(eq(locations.franchiseeId, franchiseeId));
  const today = todayUtc();
  const added: Finding[] = [];
  const reopened: string[] = [];
  let resolved = 0;

  for (const loc of locs) {
    const effective = resolveRequirements(ruleSets, { locationId: loc.id, brandId: loc.brandId, sizeTierId: f.sizeTierId });
    const ev = await evidenceFor(loc.id);
    const findings = checkCompliance(effective, ev, today);
    const now = new Date();

    await db.transaction(async (tx) => {
      const live = await tx
        .select()
        .from(deficiencies)
        .where(and(eq(deficiencies.locationId, loc.id), ne(deficiencies.status, "RESOLVED")));
      const byFp = new Map(live.map((d) => [d.fingerprint, d]));
      const seen = new Set<string>();

      for (const finding of findings) {
        const fp = fingerprint(loc.id, finding);
        if (seen.has(fp)) continue;
        seen.add(fp);
        const existing = byFp.get(fp);
        if (existing) {
          // Decision: a new certificate accepted after a dismissal brings the
          // deficiency back for another look, if it's still found.
          const reopen =
            existing.status === "DISMISSED" &&
            !!existing.decidedAt &&
            !!ev.latestAcceptedAt &&
            ev.latestAcceptedAt > existing.decidedAt;
          await tx
            .update(deficiencies)
            .set({
              found: finding.found,
              message: finding.message,
              lastSeenAt: now,
              ...(reopen ? { status: "OPEN" as const, dismissReason: null, decidedById: null, decidedAt: null } : {}),
            })
            .where(eq(deficiencies.id, existing.id));
          if (reopen) {
            added.push(finding);
            reopened.push(existing.id);
          }
        } else {
          await tx.insert(deficiencies).values({
            franchisorId: f.franchisorId,
            franchiseeId: f.id,
            locationId: loc.id,
            fingerprint: fp,
            ...finding,
          });
          added.push(finding);
        }
      }
      const gone = live.filter((d) => !seen.has(d.fingerprint)).map((d) => d.id);
      if (gone.length) {
        await tx.update(deficiencies).set({ status: "RESOLVED", resolvedAt: now }).where(inArray(deficiencies.id, gone));
        resolved += gone.length;
      }
      await tx.update(locations).set({ complianceCheckedAt: now }).where(eq(locations.id, loc.id));
    });
  }

  if (added.length || resolved) {
    await recordAudit({
      actorId: null,
      franchisorId: f.franchisorId,
      action: "compliance.recheck",
      entityType: "Franchisee",
      entityId: f.id,
      details: { added: added.map((a) => `${a.code} ${a.item}`), reopenedAfterNewCertificate: reopened, resolved },
    });
  }
  // Step 6: when `added` is not empty, email the deficiency list to the
  // franchisor and the franchisee.
  return { added: added.length, resolved };
}

// Re-checks every active franchisee of a franchisor (after a requirement change).
export async function recheckFranchisor(franchisorId: string): Promise<RecheckResult> {
  const sets = await loadRuleSets(franchisorId);
  const list = await db
    .select({ id: franchisees.id })
    .from(franchisees)
    .where(and(eq(franchisees.franchisorId, franchisorId), eq(franchisees.active, true)));
  const total = { added: 0, resolved: 0 };
  for (const f of list) {
    const r = await recheckFranchisee(f.id, sets);
    total.added += r.added;
    total.resolved += r.resolved;
  }
  return total;
}

// Runs a re-check without letting an error break the action that triggered it.
export async function safely(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    console.error("Compliance re-check failed", e);
  }
}
