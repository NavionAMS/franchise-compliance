import "server-only";
import { eq } from "drizzle-orm";
import { coverageLines, franchisees, locations, requirementSets } from "@/db/schema";
import { COVERAGE_TYPES, type CoverageLine } from "./coverage";
import { db } from "./db";
import { resolveRequirements, type Effective, type RuleSet } from "./requirements";

// Makes sure a franchisor has its franchise-wide set (created on first visit).
export async function ensureFranchiseSet(franchisorId: string) {
  await db
    .insert(requirementSets)
    .values({ franchisorId, scopeType: "FRANCHISE", scopeId: null })
    .onConflictDoNothing();
}

// A franchisor's own coverage lines (beyond the standard list).
export async function loadCoverageLines(franchisorId: string): Promise<CoverageLine[]> {
  const rows = await db.select().from(coverageLines).where(eq(coverageLines.franchisorId, franchisorId));
  return rows.map((r) => ({ name: r.name, aliases: r.aliases })).sort((a, b) => a.name.localeCompare(b.name));
}

// Every coverage name a franchisor can require: standard ones plus its own.
export async function coverageChoices(franchisorId: string): Promise<string[]> {
  return [...COVERAGE_TYPES, ...(await loadCoverageLines(franchisorId)).map((l) => l.name)];
}

// All of a franchisor's requirement sets, in the shape the resolver uses.
export async function loadRuleSets(franchisorId: string): Promise<RuleSet[]> {
  const sets = await db.query.requirementSets.findMany({
    where: eq(requirementSets.franchisorId, franchisorId),
    with: { coverages: { with: { limits: true } }, endorsements: true },
  });
  return sets.map((s) => ({
    id: s.id,
    scopeType: s.scopeType,
    scopeId: s.scopeId,
    certificateHolder: s.certificateHolder,
    coverages: s.coverages.map((c) => ({
      coverageType: c.coverageType,
      required: c.required,
      statutory: c.statutory,
      umbrellaCounts: c.umbrellaCounts,
      limits: c.limits.map((l) => ({ limitName: l.limitName, minAmount: l.minAmount })),
    })),
    endorsements: s.endorsements.map((e) => ({
      coverageType: e.coverageType,
      endorsementType: e.endorsementType,
      wording: e.wording,
      required: e.required,
    })),
  }));
}

// Requirements that apply to each location of a franchisee.
export async function effectiveForFranchisee(
  franchiseeId: string,
): Promise<{ locationId: string; label: string; effective: Effective }[]> {
  const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, franchiseeId) });
  if (!f) return [];
  const sets = await loadRuleSets(f.franchisorId);
  const locs = await db.select().from(locations).where(eq(locations.franchiseeId, franchiseeId));
  return locs.map((l) => ({
    locationId: l.id,
    label: l.unitNumber ? `Unit ${l.unitNumber} · ${l.address}` : l.address,
    effective: resolveRequirements(sets, { locationId: l.id, brandId: l.brandId, sizeTierId: f.sizeTierId }),
  }));
}
