import { describe, expect, it } from "vitest";
import { resolveRequirements, type RuleSet } from "./requirements";
import { parseDollars } from "./coverage";

const gl = (occ: number, agg: number) => ({
  coverageType: "General Liability",
  required: true,
  statutory: false,
  limits: [
    { limitName: "Each occurrence", minAmount: occ },
    { limitName: "General aggregate", minAmount: agg },
  ],
});
const auto = { coverageType: "Automobile Liability", required: true, statutory: false, limits: [{ limitName: "Combined single limit", minAmount: 1_000_000 }] };
const ai = { coverageType: "General Liability", endorsementType: "Additional Insured", wording: "Franchisor Inc.", required: true };
const wos = { coverageType: "Automobile Liability", endorsementType: "Waiver of Subrogation", wording: null, required: true };

const franchise: RuleSet = {
  id: "f",
  scopeType: "FRANCHISE",
  scopeId: null,
  certificateHolder: "Franchisor Inc., 1 Main St",
  coverages: [gl(1_000_000, 2_000_000), auto],
  endorsements: [ai, wos],
};
const brandB: RuleSet = { id: "b", scopeType: "BRAND", scopeId: "brand-1", certificateHolder: null, coverages: [gl(2_000_000, 4_000_000)], endorsements: [] };
const sizeS: RuleSet = { id: "s", scopeType: "SIZE_TIER", scopeId: "multi", certificateHolder: null, coverages: [gl(3_000_000, 6_000_000)], endorsements: [] };
const loc9: RuleSet = {
  id: "l",
  scopeType: "LOCATION",
  scopeId: "loc-9",
  certificateHolder: "Landlord LLC",
  coverages: [{ ...auto, required: false }],
  endorsements: [],
};
const all = [franchise, brandB, sizeS, loc9];
const occ = (e: ReturnType<typeof resolveRequirements>) =>
  e.coverages.find((c) => c.coverageType === "General Liability")?.limits[0].minAmount;

describe("resolveRequirements", () => {
  it("uses the franchise-wide rules when nothing specific applies", () => {
    const e = resolveRequirements(all, { locationId: "loc-1", brandId: null, sizeTierId: null });
    expect(occ(e)).toBe(1_000_000);
    expect(e.coverages.map((c) => c.coverageType)).toEqual(["Automobile Liability", "General Liability"]);
    expect(e.endorsements).toHaveLength(2);
    expect(e.overrides).toEqual([]);
    expect(e.certificateHolder?.value).toBe("Franchisor Inc., 1 Main St");
  });

  it("a brand rule replaces the franchise-wide rule for the same coverage", () => {
    const e = resolveRequirements(all, { locationId: "loc-1", brandId: "brand-1", sizeTierId: null });
    expect(occ(e)).toBe(2_000_000);
    expect(e.overrides).toEqual([{ item: "General Liability", replacedBy: { setId: "b", scopeType: "BRAND" } }]);
    // Coverage the brand doesn't mention still comes from the franchise-wide set.
    expect(e.coverages.find((c) => c.coverageType === "Automobile Liability")?.source.scopeType).toBe("FRANCHISE");
  });

  it("the specific rule replaces even when it is lower than franchise-wide", () => {
    const low: RuleSet = { ...brandB, coverages: [gl(500_000, 1_000_000)] };
    const e = resolveRequirements([franchise, low], { locationId: null, brandId: "brand-1", sizeTierId: null });
    expect(occ(e)).toBe(500_000);
  });

  it("precedence is location > brand > size > franchise-wide", () => {
    const e = resolveRequirements(all, { locationId: "loc-1", brandId: "brand-1", sizeTierId: "multi" });
    expect(occ(e)).toBe(2_000_000); // brand beats size
    const s = resolveRequirements(all, { locationId: "loc-1", brandId: null, sizeTierId: "multi" });
    expect(occ(s)).toBe(3_000_000);
  });

  it("a location rule can drop a coverage, which also drops its endorsements", () => {
    const e = resolveRequirements(all, { locationId: "loc-9", brandId: null, sizeTierId: null });
    expect(e.coverages.map((c) => c.coverageType)).toEqual(["General Liability"]);
    expect(e.endorsements.map((x) => x.endorsementType)).toEqual(["Additional Insured"]);
    expect(e.overrides.map((o) => o.item)).toEqual(["Automobile Liability"]);
    expect(e.certificateHolder?.value).toBe("Landlord LLC");
  });

  it("ignores sets for other brands, sizes and locations", () => {
    const e = resolveRequirements(all, { locationId: "loc-2", brandId: "brand-2", sizeTierId: "single" });
    expect(occ(e)).toBe(1_000_000);
    expect(e.overrides).toEqual([]);
  });
});

describe("parseDollars", () => {
  it("reads common ways of writing limits", () => {
    expect(parseDollars("1,000,000")).toBe(1_000_000);
    expect(parseDollars("$2000000")).toBe(2_000_000);
    expect(parseDollars("1M")).toBe(1_000_000);
    expect(parseDollars("2.5m")).toBe(2_500_000);
    expect(parseDollars("500k")).toBe(500_000);
    expect(parseDollars("abc")).toBeNull();
    expect(parseDollars("0")).toBeNull();
  });
});
