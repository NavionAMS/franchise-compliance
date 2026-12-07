import { describe, expect, it } from "vitest";
import { flattenCertificate, flattenEndorsement } from "./fields";
import { CertificateSchema } from "./types";
import { sampleCertificate } from "./sample";

const sure = <T,>(value: T) => ({ value, confidence: 0.98 });

describe("flattenCertificate", () => {
  it("a clean reading has nothing uncertain", () => {
    const fields = flattenCertificate(sampleCertificate("clean"));
    expect(fields.filter((f) => f.uncertain)).toEqual([]);
    expect(fields.find((f) => f.key === "p0.limit0")?.display).toBe("$1,000,000");
  });

  it("flags low-confidence values and missing required values", () => {
    const c = sampleCertificate("clean");
    c.policies[0].expirationDate = { value: "2027-03-01", confidence: 0.6 };
    c.policies[1].policyNumber = { value: null, confidence: 0.2 };
    const uncertain = flattenCertificate(c).filter((f) => f.uncertain);
    expect(uncertain.map((f) => [f.key, f.reason])).toEqual([
      ["p0.expirationDate", "low_confidence"],
      ["p1.policyNumber", "missing"],
    ]);
  });

  it("a missing optional value is not uncertain", () => {
    const c = sampleCertificate("clean");
    c.producer = { value: null, confidence: 0.3 };
    expect(flattenCertificate(c).find((f) => f.key === "producer")?.uncertain).toBe(false);
  });

  it("a certificate with no policies needs review", () => {
    const c = { ...sampleCertificate("clean"), policies: [] };
    expect(flattenCertificate(c).filter((f) => f.uncertain).map((f) => f.key)).toEqual(["policies"]);
  });

  it("the threshold can be changed", () => {
    const c = sampleCertificate("clean");
    c.insuredName = { value: "X LLC", confidence: 0.9 };
    expect(flattenCertificate(c, 0.95).find((f) => f.key === "insuredName")?.uncertain).toBe(true);
  });

  it("sample data matches the schema the reader must return", () => {
    expect(CertificateSchema.safeParse(sampleCertificate("clean")).success).toBe(true);
    expect(CertificateSchema.safeParse(sampleCertificate("uncertain")).success).toBe(true);
  });
});

describe("flattenEndorsement", () => {
  it("requires type and policy number", () => {
    const fields = flattenEndorsement({
      endorsementType: sure("Additional Insured"),
      coverageType: sure("General Liability"),
      policyNumber: { value: null, confidence: 0 },
      formNumber: sure("CG 20 26 04 13"),
      namedParty: sure("Franchisor Inc."),
      effectiveDate: sure("2026-03-01"),
    });
    expect(fields.filter((f) => f.uncertain).map((f) => f.key)).toEqual(["policyNumber"]);
  });
});
