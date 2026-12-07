// Sample readings for development and tests, used when READER=sample.
// They are clearly fake (insured "SAMPLE READING ...") and never used in
// production.
import type { CertificateExtraction, EndorsementExtraction } from "./types";

const f = <T,>(value: T | null, confidence = 0.97) => ({ value, confidence });

export function sampleCertificate(variant: "clean" | "uncertain"): CertificateExtraction {
  const year = new Date().getFullYear();
  const c: CertificateExtraction = {
    insuredName: f("SAMPLE READING - Franchisee LLC"),
    certificateHolder: f("Franchisor Inc., 1 Main St, Dallas TX 75201"),
    producer: f("Sample Insurance Agency"),
    issueDate: f(`${year}-01-15`),
    policies: [
      {
        coverageType: f("General Liability"),
        carrier: f("Sample Casualty Co."),
        policyNumber: f("GL-1234567"),
        effectiveDate: f(`${year}-03-01`),
        expirationDate: f(`${year + 1}-03-01`),
        statutory: f(null, 0.9),
        additionalInsured: f(true),
        waiverOfSubrogation: f(true),
        limits: [
          { limitName: "Each occurrence", amount: f(1_000_000) },
          { limitName: "General aggregate", amount: f(2_000_000) },
        ],
      },
      {
        coverageType: f("Workers Compensation"),
        carrier: f("Sample Mutual"),
        policyNumber: f("WC-7654321"),
        effectiveDate: f(`${year}-03-01`),
        expirationDate: f(`${year + 1}-03-01`),
        statutory: f(true),
        additionalInsured: f(null, 0.9),
        waiverOfSubrogation: f(true),
        limits: [{ limitName: "Each accident", amount: f(1_000_000) }],
      },
    ],
    descriptionOfOperations: "Sample reading for development.",
  };
  if (variant === "uncertain") {
    c.policies[0].expirationDate = f(`${year + 1}-03-01`, 0.55);
    c.policies[0].limits[1].amount = f(2_000_000, 0.62);
  }
  return c;
}

export function sampleEndorsement(): EndorsementExtraction {
  return {
    endorsementType: f("Additional Insured"),
    coverageType: f("General Liability"),
    policyNumber: f("GL-1234567"),
    formNumber: f("CG 20 26"),
    namedParty: f("Franchisor Inc."),
    effectiveDate: f(`${new Date().getFullYear()}-03-01`),
  };
}
