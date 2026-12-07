import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { deficiencies, franchisees, franchisors, locations, submissions } from "@/db/schema";
import { db } from "../db";
import { SCOPE_LABEL, type Override } from "../requirements";
import { appUrl, flushEmails, franchiseeRecipients, franchisorRecipients, queueCoalescedEmail, queueEmail } from "./outbox";
import * as T from "./templates";

export function locationLabel(l: { unitNumber: string | null; address: string }): string {
  return l.unitNumber ? `Unit ${l.unitNumber}, ${l.address}` : l.address;
}

async function names(franchiseeId: string) {
  const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, franchiseeId) });
  if (!f) return null;
  const fr = await db.query.franchisors.findFirst({ where: eq(franchisors.id, f.franchisorId) });
  return { f, franchisorName: fr?.name ?? "Your franchisor" };
}

// Current open + approved deficiencies, in the wording the franchisee sees.
async function activeDeficiencies(franchiseeId: string, locationIds?: string[]): Promise<T.DeficiencyLine[]> {
  const rows = await db
    .select({ text: deficiencies.message, edited: deficiencies.franchisorMessage, unit: locations.unitNumber, address: locations.address })
    .from(deficiencies)
    .innerJoin(locations, eq(deficiencies.locationId, locations.id))
    .where(
      and(
        eq(deficiencies.franchiseeId, franchiseeId),
        inArray(deficiencies.status, ["OPEN", "APPROVED"]),
        locationIds?.length ? inArray(deficiencies.locationId, locationIds) : undefined,
      ),
    );
  return rows.map((r) => ({ location: locationLabel({ unitNumber: r.unit, address: r.address }), text: r.edited ?? r.text }));
}

// After an upload has been read (and checked, if accepted automatically):
// tell the franchisor the result, or that it needs their review.
export async function notifyUploadProcessed(submissionId: string): Promise<void> {
  const sub = await db.query.submissions.findFirst({ where: eq(submissions.id, submissionId), with: { locations: true } });
  if (!sub) return;
  const n = await names(sub.franchiseeId);
  if (!n) return;
  const to = await franchisorRecipients(sub.franchisorId);
  const meta = { franchisorId: sub.franchisorId, franchiseeId: sub.franchiseeId };
  if (sub.status === "NEEDS_REVIEW") {
    await queueEmail(
      to,
      T.reviewNeeded({ franchisee: n.f.legalName, reason: sub.readError ? "unreadable" : "uncertain", url: appUrl(`/review/${sub.id}`) }),
      { ...meta, kind: "review_needed" },
      `review_needed:${sub.id}`,
    );
  } else if (sub.status === "READY") {
    const defs = await activeDeficiencies(sub.franchiseeId, sub.locations.map((l) => l.locationId));
    await queueEmail(
      to,
      T.uploadResult({ franchisee: n.f.legalName, compliant: defs.length === 0, deficiencies: defs, url: appUrl(`/franchisees/${sub.franchiseeId}`) }),
      { ...meta, kind: "upload_result" },
      `upload_result:${sub.id}`,
    );
  }
  await flushEmails();
}

export async function notifyReuploadRequested(submissionId: string): Promise<void> {
  const sub = await db.query.submissions.findFirst({ where: eq(submissions.id, submissionId) });
  if (!sub || sub.status !== "REUPLOAD_REQUESTED") return;
  const n = await names(sub.franchiseeId);
  if (!n) return;
  await queueEmail(
    await franchiseeRecipients(sub.franchiseeId),
    T.reuploadRequest({ franchisor: n.franchisorName, reason: sub.reuploadReason ?? "", url: appUrl(`/franchisees/${sub.franchiseeId}`) }),
    { kind: "reupload_request", franchisorId: sub.franchisorId, franchiseeId: sub.franchiseeId },
    `reupload_request:${sub.id}`,
  );
  await flushEmails();
}

// New deficiencies found by a check: sent to the franchisee and the
// franchisor (the franchisor is skipped after an upload, because the upload
// result email already lists them).
export async function notifyDeficienciesFound(
  franchiseeId: string,
  items: T.DeficiencyLine[],
  opts: { franchisor: boolean },
): Promise<void> {
  if (!items.length) return;
  const n = await names(franchiseeId);
  if (!n) return;
  const base = { franchisee: n.f.legalName, franchisor: n.franchisorName, items, url: appUrl(`/franchisees/${franchiseeId}`) };
  const meta = { kind: "deficiencies_found", franchisorId: n.f.franchisorId, franchiseeId };
  await queueEmail(await franchiseeRecipients(franchiseeId), T.deficienciesFound({ ...base, audience: "franchisee" }), meta);
  if (opts.franchisor) {
    await queueEmail(await franchisorRecipients(n.f.franchisorId), T.deficienciesFound({ ...base, audience: "franchisor" }), meta);
  }
  await flushEmails();
}

// The franchisor approved, edited, dismissed or reopened a deficiency.
// Waits 10 minutes and sends only the latest list, so going through several
// deficiencies in a row produces one email.
export async function notifyDeficiencyListUpdated(franchiseeId: string): Promise<void> {
  const n = await names(franchiseeId);
  if (!n) return;
  await queueCoalescedEmail(
    await franchiseeRecipients(franchiseeId),
    T.deficiencyListUpdated({ franchisor: n.franchisorName, items: await activeDeficiencies(franchiseeId), url: appUrl(`/franchisees/${franchiseeId}`) }),
    { kind: "deficiency_list_updated", franchisorId: n.f.franchisorId, franchiseeId },
  );
}

// A location, brand or size rule replaced franchise-wide rules for a location.
export async function notifySpecificRules(franchiseeId: string, locationId: string, overrides: Override[]): Promise<void> {
  const n = await names(franchiseeId);
  const loc = await db.query.locations.findFirst({ where: eq(locations.id, locationId) });
  if (!n || !loc || !overrides.length) return;
  const base = {
    franchisee: n.f.legalName,
    location: locationLabel(loc),
    items: overrides.map((o) => ({ item: o.item, rule: SCOPE_LABEL[o.replacedBy.scopeType].toLowerCase() })),
    url: appUrl(`/franchisees/${franchiseeId}`),
  };
  const meta = { kind: "specific_rule_applied", franchisorId: n.f.franchisorId, franchiseeId };
  await queueEmail(await franchiseeRecipients(franchiseeId), T.specificRuleApplied({ ...base, audience: "franchisee" }), meta);
  await queueEmail(await franchisorRecipients(n.f.franchisorId), T.specificRuleApplied({ ...base, audience: "franchisor" }), meta);
  await flushEmails();
}
