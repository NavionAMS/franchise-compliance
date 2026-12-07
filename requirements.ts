// Works out which requirements apply to one location of one franchisee.
// Pure function (no database access) so the rules can be unit tested; the
// compliance engine (step 5) uses the same function.
//
// Rule: a more specific set replaces the franchise-wide rule for every
// coverage or endorsement it lists. When more than one specific set lists
// the same item, the most specific wins:
//     LOCATION  >  BRAND  >  SIZE_TIER  >  FRANCHISE

export type ScopeType = "FRANCHISE" | "BRAND" | "SIZE_TIER" | "LOCATION";

export const SCOPE_PRECEDENCE: ScopeType[] = ["LOCATION", "BRAND", "SIZE_TIER", "FRANCHISE"];

export const SCOPE_LABEL: Record<ScopeType, string> = {
  FRANCHISE: "Franchise-wide",
  BRAND: "Brand",
  SIZE_TIER: "Franchisee size",
  LOCATION: "Location",
};

export type CoverageRule = {
  coverageType: string;
  required: boolean;
  statutory: boolean;
  umbrellaCounts?: boolean; // see umbrellaCountsFor()
  limits: { limitName: string; minAmount: number }[];
};

// Whether an umbrella/excess limit may be added to this coverage's limits.
// General liability: always (decision). Automobile liability: if the
// franchisor's requirement says so. Other coverages: never.
export function umbrellaCountsFor(c: Pick<CoverageRule, "coverageType" | "umbrellaCounts">): boolean {
  if (c.coverageType === "General Liability") return true;
  if (c.coverageType === "Automobile Liability") return !!c.umbrellaCounts;
  return false;
}

export type EndorsementRule = {
  coverageType: string;
  endorsementType: string;
  wording: string | null;
  required: boolean;
};

export type RuleSet = {
  id: string;
  scopeType: ScopeType;
  scopeId: string | null;
  certificateHolder: string | null;
  coverages: CoverageRule[];
  endorsements: EndorsementRule[];
};

export type Context = {
  locationId: string | null;
  brandId: string | null;
  sizeTierId: string | null;
};

export type Source = { setId: string; scopeType: ScopeType };

// An item where a specific rule replaced the franchise-wide one.
// Step 6 sends the "specific rule applied" notice from this list.
export type Override = {
  item: string; // e.g. "General Liability" or "General Liability: Additional Insured"
  replacedBy: Source;
};

export type Effective = {
  coverages: (CoverageRule & { source: Source })[];
  endorsements: (EndorsementRule & { source: Source })[];
  certificateHolder: { value: string; source: Source } | null;
  overrides: Override[];
};

function applies(set: RuleSet, ctx: Context): boolean {
  switch (set.scopeType) {
    case "FRANCHISE":
      return true;
    case "LOCATION":
      return set.scopeId !== null && set.scopeId === ctx.locationId;
    case "BRAND":
      return set.scopeId !== null && set.scopeId === ctx.brandId;
    case "SIZE_TIER":
      return set.scopeId !== null && set.scopeId === ctx.sizeTierId;
  }
}

export function resolveRequirements(sets: RuleSet[], ctx: Context): Effective {
  const ordered = sets
    .filter((s) => applies(s, ctx))
    .sort((a, b) => SCOPE_PRECEDENCE.indexOf(a.scopeType) - SCOPE_PRECEDENCE.indexOf(b.scopeType));

  const coverageWinner = new Map<string, CoverageRule & { source: Source }>();
  const endorsementWinner = new Map<string, EndorsementRule & { source: Source }>();
  const franchiseCoverage = new Set<string>();
  const franchiseEndorsement = new Set<string>();
  let certificateHolder: Effective["certificateHolder"] = null;

  for (const set of ordered) {
    const source = { setId: set.id, scopeType: set.scopeType };
    if (!certificateHolder && set.certificateHolder) certificateHolder = { value: set.certificateHolder, source };
    for (const c of set.coverages) {
      if (set.scopeType === "FRANCHISE") franchiseCoverage.add(c.coverageType);
      if (!coverageWinner.has(c.coverageType)) coverageWinner.set(c.coverageType, { ...c, source });
    }
    for (const e of set.endorsements) {
      const key = `${e.coverageType}: ${e.endorsementType}`;
      if (set.scopeType === "FRANCHISE") franchiseEndorsement.add(key);
      if (!endorsementWinner.has(key)) endorsementWinner.set(key, { ...e, source });
    }
  }

  const overrides: Override[] = [];
  for (const [key, c] of coverageWinner) {
    if (c.source.scopeType !== "FRANCHISE" && franchiseCoverage.has(key)) overrides.push({ item: key, replacedBy: c.source });
  }
  for (const [key, e] of endorsementWinner) {
    if (e.source.scopeType !== "FRANCHISE" && franchiseEndorsement.has(key)) overrides.push({ item: key, replacedBy: e.source });
  }

  const coverages = [...coverageWinner.values()].filter((c) => c.required);
  const requiredCoverage = new Set(coverages.map((c) => c.coverageType));
  // An endorsement only applies when its coverage is required.
  const endorsements = [...endorsementWinner.values()].filter(
    (e) => e.required && requiredCoverage.has(e.coverageType),
  );

  return {
    coverages: coverages.sort((a, b) => a.coverageType.localeCompare(b.coverageType)),
    endorsements: endorsements.sort(
      (a, b) => a.coverageType.localeCompare(b.coverageType) || a.endorsementType.localeCompare(b.endorsementType),
    ),
    certificateHolder,
    overrides,
  };
}
