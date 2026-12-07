import "server-only";
import { and, count, eq, inArray, max } from "drizzle-orm";
import { deficiencies, franchisees, franchisors, locations, submissions } from "@/db/schema";
import { db } from "./db";
import { daysBetween, requiredPolicies } from "./compliance";
import { evidenceFor } from "./compliance-db";
import { loadCoverageLines, loadRuleSets } from "./requirements-db";
import { resolveRequirements } from "./requirements";
import { franchiseeStatus, locationStatus, type Status } from "./status";
import { locationLabel } from "./email/notify";

export const todayIso = () => new Date().toISOString().slice(0, 10);

export type Expiration = {
  franchiseeId: string;
  franchisee: string;
  location: string;
  coverage: string;
  policyNumber: string;
  expires: string;
  daysLeft: number;
};

export type FranchiseeRow = {
  id: string;
  name: string;
  status: Status;
  locations: number;
  locationStatuses: { id: string; label: string; status: Status }[];
  activeDeficiencies: number;
  waitingReview: number;
  lastUpload: Date | null;
  nextExpiration: Expiration | null;
};

export type FranchisorSummary = {
  franchisorId: string;
  name: string;
  rows: FranchiseeRow[];
  counts: Record<Status, number>;
  waitingReview: number;
  expirations: Expiration[]; // next 90 days, soonest first
  lapsed: Expiration[];
};

// Everything the franchisor dashboard shows, for active franchisees.
export async function franchisorSummary(franchisorId: string, today = todayIso()): Promise<FranchisorSummary | null> {
  const fr = await db.query.franchisors.findFirst({ where: eq(franchisors.id, franchisorId) });
  if (!fr) return null;
  const [sets, lines] = await Promise.all([loadRuleSets(franchisorId), loadCoverageLines(franchisorId)]);
  const fs = await db
    .select()
    .from(franchisees)
    .where(and(eq(franchisees.franchisorId, franchisorId), eq(franchisees.active, true)));
  const ids = fs.map((f) => f.id);

  const [locs, defs, reviews, uploads] = ids.length
    ? await Promise.all([
        db.select().from(locations).where(inArray(locations.franchiseeId, ids)),
        db
          .select({ locationId: deficiencies.locationId, code: deficiencies.code, n: count() })
          .from(deficiencies)
          .where(and(eq(deficiencies.franchisorId, franchisorId), inArray(deficiencies.status, ["OPEN", "APPROVED"])))
          .groupBy(deficiencies.locationId, deficiencies.code),
        db
          .select({ franchiseeId: submissions.franchiseeId, n: count() })
          .from(submissions)
          .where(and(eq(submissions.franchisorId, franchisorId), eq(submissions.status, "NEEDS_REVIEW")))
          .groupBy(submissions.franchiseeId),
        db
          .select({ franchiseeId: submissions.franchiseeId, last: max(submissions.createdAt) })
          .from(submissions)
          .where(eq(submissions.franchisorId, franchisorId))
          .groupBy(submissions.franchiseeId),
      ])
    : [[], [], [], []];

  const counts = Object.fromEntries(
    (["COMPLIANT", "NOT_COMPLIANT", "NO_CERTIFICATE", "NOT_CHECKED", "NO_REQUIREMENTS", "NO_LOCATIONS"] as Status[]).map((s) => [s, 0]),
  ) as Record<Status, number>;
  const rows: FranchiseeRow[] = [];
  const allExp: Expiration[] = [];

  for (const f of fs) {
    const myLocs = locs.filter((l) => l.franchiseeId === f.id);
    const locationStatuses: FranchiseeRow["locationStatuses"] = [];
    const exps: Expiration[] = [];
    let active = 0;
    for (const l of myLocs) {
      const eff = resolveRequirements(sets, { locationId: l.id, brandId: l.brandId, sizeTierId: f.sizeTierId });
      const d = defs.filter((x) => x.locationId === l.id);
      const n = d.reduce((s, x) => s + x.n, 0);
      active += n;
      const label = locationLabel(l);
      locationStatuses.push({
        id: l.id,
        label,
        status: locationStatus({
          hasRequirements: eff.coverages.length > 0,
          checked: !!l.complianceCheckedAt,
          activeDeficiencies: n,
          noCertificate: d.some((x) => x.code === "NO_CERTIFICATE"),
        }),
      });
      for (const p of requiredPolicies(eff, await evidenceFor(l.id), lines)) {
        exps.push({
          franchiseeId: f.id,
          franchisee: f.legalName,
          location: label,
          coverage: p.coverageType,
          policyNumber: p.policyNumber,
          expires: p.expirationDate,
          daysLeft: daysBetween(today, p.expirationDate),
        });
      }
    }
    const status = franchiseeStatus(locationStatuses.map((x) => x.status));
    counts[status]++;
    const upcoming = exps.filter((e) => e.daysLeft >= 0).sort((a, b) => a.daysLeft - b.daysLeft);
    rows.push({
      id: f.id,
      name: f.legalName,
      status,
      locations: myLocs.length,
      locationStatuses,
      activeDeficiencies: active,
      waitingReview: reviews.find((r) => r.franchiseeId === f.id)?.n ?? 0,
      lastUpload: uploads.find((u) => u.franchiseeId === f.id)?.last ?? null,
      nextExpiration: upcoming[0] ?? null,
    });
    allExp.push(...exps);
  }

  rows.sort((a, b) => a.name.localeCompare(b.name));
  return {
    franchisorId,
    name: fr.name,
    rows,
    counts,
    waitingReview: reviews.reduce((s, r) => s + r.n, 0),
    expirations: allExp.filter((e) => e.daysLeft >= 0 && e.daysLeft <= 90).sort((a, b) => a.daysLeft - b.daysLeft),
    lapsed: allExp.filter((e) => e.daysLeft < 0).sort((a, b) => a.daysLeft - b.daysLeft),
  };
}
