// Turns an extraction into a flat list of fields for the review screen, and
// decides which readings are uncertain. Pure functions, unit tested.
import { formatDollars } from "../coverage";
import type { CertificateExtraction, EndorsementExtraction, Field } from "./types";

export const DEFAULT_CONFIDENCE_THRESHOLD = 0.85;

export function confidenceThreshold(): number {
  const n = Number(process.env.READING_CONFIDENCE_THRESHOLD);
  return n > 0 && n <= 1 ? n : DEFAULT_CONFIDENCE_THRESHOLD;
}

export type FlatField = {
  key: string; // stable id used by the review form
  label: string;
  display: string;
  confidence: number;
  uncertain: boolean;
  reason: "low_confidence" | "missing" | null;
};

const show = (v: unknown, kind: "text" | "money" | "bool" = "text"): string => {
  if (v === null || v === undefined || v === "") return "Not found";
  if (kind === "money" && typeof v === "number") return formatDollars(v);
  if (kind === "bool") return v ? "Yes" : "No";
  return String(v);
};

function flat(
  key: string,
  label: string,
  f: Field<unknown>,
  threshold: number,
  opts: { required?: boolean; kind?: "text" | "money" | "bool" } = {},
): FlatField {
  const missing = f.value === null || f.value === "";
  const reason = missing && opts.required ? "missing" : !missing && f.confidence < threshold ? "low_confidence" : null;
  return { key, label, display: show(f.value, opts.kind), confidence: f.confidence, uncertain: reason !== null, reason };
}

export function flattenCertificate(c: CertificateExtraction, threshold = DEFAULT_CONFIDENCE_THRESHOLD): FlatField[] {
  const out: FlatField[] = [
    flat("insuredName", "Insured", c.insuredName, threshold, { required: true }),
    flat("certificateHolder", "Certificate holder", c.certificateHolder, threshold),
    flat("producer", "Producer (agent)", c.producer, threshold),
    flat("issueDate", "Certificate date", c.issueDate, threshold),
  ];
  if (c.policies.length === 0) {
    out.push({ key: "policies", label: "Policies", display: "None found", confidence: 0, uncertain: true, reason: "missing" });
  }
  c.policies.forEach((p, i) => {
    const name = p.coverageType.value ?? `Policy ${i + 1}`;
    const k = (s: string) => `p${i}.${s}`;
    out.push(
      flat(k("coverageType"), `${name}: coverage type`, p.coverageType, threshold, { required: true }),
      flat(k("carrier"), `${name}: insurer`, p.carrier, threshold, { required: true }),
      flat(k("policyNumber"), `${name}: policy number`, p.policyNumber, threshold, { required: true }),
      flat(k("effectiveDate"), `${name}: effective date`, p.effectiveDate, threshold, { required: true }),
      flat(k("expirationDate"), `${name}: expiration date`, p.expirationDate, threshold, { required: true }),
    );
    if (p.statutory.value !== null) out.push(flat(k("statutory"), `${name}: statutory limits`, p.statutory, threshold, { kind: "bool" }));
    if (p.additionalInsured.value !== null)
      out.push(flat(k("additionalInsured"), `${name}: additional insured box`, p.additionalInsured, threshold, { kind: "bool" }));
    if (p.waiverOfSubrogation.value !== null)
      out.push(flat(k("waiverOfSubrogation"), `${name}: waiver of subrogation box`, p.waiverOfSubrogation, threshold, { kind: "bool" }));
    p.limits.forEach((l, j) =>
      out.push(flat(k(`limit${j}`), `${name}: ${l.limitName}`, l.amount, threshold, { required: true, kind: "money" })),
    );
  });
  return out;
}

export function flattenEndorsement(e: EndorsementExtraction, threshold = DEFAULT_CONFIDENCE_THRESHOLD): FlatField[] {
  return [
    flat("endorsementType", "Endorsement type", e.endorsementType, threshold, { required: true }),
    flat("coverageType", "Applies to coverage", e.coverageType, threshold),
    flat("policyNumber", "Policy number", e.policyNumber, threshold, { required: true }),
    flat("formNumber", "Form number", e.formNumber, threshold),
    flat("namedParty", "Named party", e.namedParty, threshold),
    flat("effectiveDate", "Effective date", e.effectiveDate, threshold),
  ];
}
