import { describe, expect, it } from "vitest";
import { canonicalLimit, checkCompliance, daysBetween, fingerprint, reminderStage, requiredPolicies, type Evidence } from "./compliance";
import { resolveRequirements, type RuleSet } from "./requirements";
import { sampleCertificate, sampleEndorsement } from "./reading/sample";

const TODAY = `${new Date().getFullYear()}-06-15`; // inside the sample policies' term

const franchise: RuleSet = {
  id: "f",
  scopeType: "FRANCHISE",
  scopeId: null,
  certificateHolder: "Franchisor Inc., 1 Main St, Dallas TX",
  coverages: [
    {
      coverageType: "General Liability",
      required: true,
      statutory: false,
      limits: [
        { limitName: "Each occurrence", minAmount: 1_000_000 },
        { limitName: "General aggregate", minAmount: 2_000_000 },
      ],
    },
    { coverageType: "Workers Compensation", required: true, statutory: true, limits: [] },
    { coverageType: "Employers Liability", required: true, statutory: false, limits: [{ limitName: "Each accident", minAmount: 1_000_000 }] },
  ],
  endorsements: [{ coverageType: "General Liability", endorsementType: "Additional Insured", wording: "Franchisor Inc.", required: true }],
};
const effective = resolveRequirements([franchise], { locationId: "L1", brandId: null, sizeTierId: null });

const evidence = (): Evidence => ({
  certificates: [{ data: sampleCertificate("clean"), uploadedAt: new Date() }],
  endorsements: [{ data: sampleEndorsement(), uploadedAt: new Date() }],
});
const codes = (ev: Evidence, today = TODAY) => checkCompliance(effective, ev, today).map((f) => `${f.code} ${f.item}`);

describe("checkCompliance", () => {
  it("a certificate that meets every requirement has no findings", () => {
    expect(codes(evidence())).toEqual([]);
  });

  it("no accepted certificate is one finding", () => {
    expect(codes({ certificates: [], endorsements: [] })).toEqual(["NO_CERTIFICATE Certificate"]);
  });

  it("no requirements means nothing to check", () => {
    const none = resolveRequirements([], { locationId: "L1", brandId: null, sizeTierId: null });
    expect(checkCompliance(none, { certificates: [], endorsements: [] }, TODAY)).toEqual([]);
  });

  it("flags a limit below the minimum with both amounts", () => {
    const ev = evidence();
    ev.certificates[0].data.policies[0].limits[0].amount.value = 500_000;
    const f = checkCompliance(effective, ev, TODAY);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ code: "LIMIT_TOO_LOW", item: "General Liability: Each occurrence", found: "$500,000" });
    expect(f[0].message).toBe("General Liability: Each occurrence is $500,000; at least $1,000,000 is required.");
  });

  it("matches limit names however they're printed", () => {
    const ev = evidence();
    ev.certificates[0].data.policies[0].limits = [
      { limitName: "EACH OCCURRENCE", amount: { value: 1_000_000, confidence: 1 } },
      { limitName: "GEN'L AGGREGATE", amount: { value: 2_000_000, confidence: 1 } },
    ];
    expect(codes(ev)).toEqual([]);
    expect(canonicalLimit("E.L. EACH ACCIDENT")).toBe("each accident");
    expect(canonicalLimit("Per Occurrence")).toBe("each occurrence");
    expect(canonicalLimit("PRODUCTS - COMP/OP AGG")).toBe("products completed operations aggregate");
  });

  it("flags a missing coverage and a missing limit", () => {
    const ev = evidence();
    ev.certificates[0].data.policies[0].limits.pop(); // drop general aggregate
    ev.certificates[0].data.policies.splice(1, 1); // drop workers comp
    expect(codes(ev)).toEqual([
      "MISSING_COVERAGE Employers Liability",
      "LIMIT_NOT_SHOWN General Liability: General aggregate",
      "MISSING_COVERAGE Workers Compensation",
    ]);
  });

  it("reads employers liability from the workers comp row", () => {
    const ev = evidence();
    ev.certificates[0].data.policies[1].limits[0].amount.value = 500_000;
    expect(codes(ev)).toEqual(["LIMIT_TOO_LOW Employers Liability: Each accident"]);
  });

  it("flags expired and not-yet-effective policies", () => {
    const y = new Date().getFullYear();
    // Employers liability shares the workers comp row, so it isn't reported twice.
    expect(codes(evidence(), `${y + 1}-03-01`)).toEqual(["EXPIRED General Liability", "EXPIRED Workers Compensation"]);
    expect(codes(evidence(), `${y}-02-01`)).toContain("NOT_YET_EFFECTIVE General Liability");
  });

  it("judges each coverage by the latest-expiring policy across uploads", () => {
    const y = new Date().getFullYear();
    const old = sampleCertificate("clean");
    old.policies.forEach((p) => (p.expirationDate.value = `${y}-01-01`));
    const ev = evidence();
    ev.certificates.unshift({ data: old, uploadedAt: new Date(0) });
    expect(codes(ev)).toEqual([]);
  });

  describe("umbrella counts toward general liability", () => {
    const y = new Date().getFullYear();
    const umbrella = (occ: number, agg: number, exp = `${y + 1}-03-01`) => ({
      coverageType: { value: "Umbrella / Excess Liability", confidence: 1 },
      carrier: { value: "Sample Excess Co.", confidence: 1 },
      policyNumber: { value: "UMB-1", confidence: 1 },
      effectiveDate: { value: `${y}-03-01`, confidence: 1 },
      expirationDate: { value: exp, confidence: 1 },
      statutory: { value: null, confidence: 1 },
      additionalInsured: { value: null, confidence: 1 },
      waiverOfSubrogation: { value: null, confidence: 1 },
      limits: [
        { limitName: "Each occurrence", amount: { value: occ, confidence: 1 } },
        { limitName: "Aggregate", amount: { value: agg, confidence: 1 } },
      ],
    });
    const highGL: RuleSet = {
      ...franchise,
      coverages: [
        {
          coverageType: "General Liability",
          required: true,
          statutory: false,
          limits: [
            { limitName: "Each occurrence", minAmount: 5_000_000 },
            { limitName: "General aggregate", minAmount: 6_000_000 },
            { limitName: "Medical expense", minAmount: 10_000 },
          ],
        },
      ],
      endorsements: [],
    };
    const eff = resolveRequirements([highGL], { locationId: "L1", brandId: null, sizeTierId: null });
    const withUmbrella = (u: ReturnType<typeof umbrella> | null) => {
      const ev = evidence();
      ev.certificates[0].data.policies[0].limits.push({ limitName: "Medical expense", amount: { value: 5_000, confidence: 1 } });
      if (u) ev.certificates[0].data.policies.push(u);
      return checkCompliance(eff, ev, TODAY);
    };

    it("GL $1M + umbrella $4M meets a $5M occurrence requirement", () => {
      const f = withUmbrella(umbrella(4_000_000, 4_000_000));
      // occurrence: 1M + 4M = 5M ok; aggregate: 2M + 4M = 6M ok; medical expense isn't topped up
      expect(f.map((x) => x.item)).toEqual(["General Liability: Medical expense"]);
    });

    it("shows the combined total when it's still short", () => {
      const f = withUmbrella(umbrella(2_000_000, 2_000_000));
      expect(f[0]).toMatchObject({
        item: "General Liability: Each occurrence",
        found: "$1,000,000 + $2,000,000 umbrella = $3,000,000",
      });
    });

    it("an expired umbrella doesn't count", () => {
      const f = withUmbrella(umbrella(4_000_000, 4_000_000, `${y}-04-01`));
      expect(f.map((x) => x.found)).toContain("$1,000,000");
    });

    it("without an umbrella the GL limit alone is judged", () => {
      expect(withUmbrella(null).map((x) => x.found)).toEqual(["$1,000,000", "$2,000,000", "$5,000"]);
    });
  });

  describe("umbrella over automobile liability (franchisor's choice)", () => {
    const y = new Date().getFullYear();
    const autoRule = (umbrellaCounts: boolean): RuleSet => ({
      ...franchise,
      certificateHolder: null,
      endorsements: [],
      coverages: [
        {
          coverageType: "Automobile Liability",
          required: true,
          statutory: false,
          umbrellaCounts,
          limits: [{ limitName: "Combined single limit", minAmount: 2_000_000 }],
        },
      ],
    });
    const ev = () => {
      const e = evidence();
      const p = e.certificates[0].data.policies;
      p.push({
        ...p[0],
        coverageType: { value: "Automobile Liability", confidence: 1 },
        limits: [{ limitName: "COMBINED SINGLE LIMIT (Ea accident)", amount: { value: 1_000_000, confidence: 1 } }],
      });
      p.push({
        ...p[0],
        coverageType: { value: "Umbrella / Excess Liability", confidence: 1 },
        expirationDate: { value: `${y + 1}-03-01`, confidence: 1 },
        limits: [{ limitName: "Each occurrence", amount: { value: 1_000_000, confidence: 1 } }],
      });
      return e;
    };
    const run = (on: boolean) =>
      checkCompliance(resolveRequirements([autoRule(on)], { locationId: "L1", brandId: null, sizeTierId: null }), ev(), TODAY);

    it("counts the umbrella when the requirement allows it", () => {
      expect(run(true)).toEqual([]);
    });

    it("judges the auto limit alone when it doesn't", () => {
      expect(run(false).map((f) => `${f.item} ${f.found}`)).toEqual(["Automobile Liability: Combined single limit $1,000,000"]);
    });
  });

  it("matches coverages printed under other names, including franchisor-defined lines", () => {
    const rules: RuleSet = {
      ...franchise,
      certificateHolder: null,
      endorsements: [],
      coverages: [
        { coverageType: "Professional Liability", required: true, statutory: false, limits: [{ limitName: "Each claim", minAmount: 1_000_000 }] },
        { coverageType: "Food Contamination", required: true, statutory: false, limits: [{ limitName: "Limit", minAmount: 50_000 }] },
      ],
    };
    const eff = resolveRequirements([rules], { locationId: "L1", brandId: null, sizeTierId: null });
    const ev = evidence();
    const p = ev.certificates[0].data.policies;
    p.push({ ...p[0], coverageType: { value: "Errors & Omissions", confidence: 1 }, limits: [{ limitName: "Each claim", amount: { value: 1_000_000, confidence: 1 } }] });
    p.push({ ...p[0], coverageType: { value: "Spoilage", confidence: 1 }, limits: [{ limitName: "Limit", amount: { value: 75_000, confidence: 1 } }] });
    const lines = [{ name: "Food Contamination", aliases: ["Spoilage", "Food Spoilage"] }];
    expect(checkCompliance(eff, ev, TODAY, lines)).toEqual([]);
    // Without the franchisor's alias, "Spoilage" isn't recognized.
    expect(checkCompliance(eff, ev, TODAY).map((f) => f.code)).toEqual(["MISSING_COVERAGE"]);
  });

  it("flags statutory limits that aren't marked", () => {
    const ev = evidence();
    ev.certificates[0].data.policies[1].statutory.value = false;
    expect(codes(ev)).toEqual(["STATUTORY_NOT_SHOWN Workers Compensation: statutory limits"]);
  });

  it("checks the certificate holder by name", () => {
    const ev = evidence();
    ev.certificates[0].data.certificateHolder.value = "Somebody Else LLC, 9 Road";
    expect(codes(ev)).toEqual(["CERTIFICATE_HOLDER Certificate holder"]);
    ev.certificates[0].data.certificateHolder.value = "FRANCHISOR INC\n1 Main Street";
    expect(codes(ev)).toEqual([]);
  });

  it("requires the endorsement document, on the right policy", () => {
    const ev = evidence();
    ev.endorsements = [];
    expect(codes(ev)).toEqual(["ENDORSEMENT_MISSING General Liability: Additional Insured"]);
    const wrongPolicy = sampleEndorsement();
    wrongPolicy.policyNumber.value = "GL-9999999";
    ev.endorsements = [{ data: wrongPolicy, uploadedAt: new Date() }];
    expect(codes(ev)).toEqual(["ENDORSEMENT_MISSING General Liability: Additional Insured"]);
  });

  it("fingerprints ignore what was found but not what was required", () => {
    const a = fingerprint("L1", { code: "LIMIT_TOO_LOW", item: "GL: Each occurrence", required: "At least $1,000,000" });
    const b = fingerprint("L1", { code: "LIMIT_TOO_LOW", item: "GL: each occurrence", required: "At least $1,000,000" });
    const c = fingerprint("L1", { code: "LIMIT_TOO_LOW", item: "GL: Each occurrence", required: "At least $2,000,000" });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("expirations", () => {
  it("reminder stages: 90, 60, 30, 10 and the day itself", () => {
    expect(reminderStage(91)).toBeNull();
    expect(reminderStage(90)).toBe(90);
    expect(reminderStage(75)).toBe(90);
    expect(reminderStage(60)).toBe(60);
    expect(reminderStage(31)).toBe(60);
    expect(reminderStage(30)).toBe(30);
    expect(reminderStage(11)).toBe(30);
    expect(reminderStage(10)).toBe(10);
    expect(reminderStage(1)).toBe(10);
    expect(reminderStage(0)).toBe(0);
    expect(reminderStage(-1)).toBeNull();
  });

  it("counts days between dates", () => {
    expect(daysBetween("2026-12-01", "2027-03-01")).toBe(90);
    expect(daysBetween("2026-03-01", "2026-03-01")).toBe(0);
    expect(daysBetween("2026-03-02", "2026-03-01")).toBe(-1);
  });

  it("lists the counted policy for each required coverage", () => {
    const y = new Date().getFullYear();
    expect(requiredPolicies(effective, evidence()).map((p) => [p.coverageType, p.policyNumber, p.expirationDate])).toEqual([
      ["General Liability", "GL-1234567", `${y + 1}-03-01`],
      ["Workers Compensation", "WC-7654321", `${y + 1}-03-01`],
    ]);
  });
});
