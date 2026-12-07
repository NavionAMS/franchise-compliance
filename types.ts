// The shape of what the reader extracts from a certificate or endorsement.
// Every value carries the reader's confidence (0 to 1). Nobody can change a
// value: the franchisor can only accept it or ask for a new upload.
import { z } from "zod";

const field = <T extends z.ZodTypeAny>(t: T) =>
  z.object({ value: t.nullable(), confidence: z.number().min(0).max(1) });

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD");

export const PolicySchema = z.object({
  coverageType: field(z.string()),
  carrier: field(z.string()),
  policyNumber: field(z.string()),
  effectiveDate: field(isoDate),
  expirationDate: field(isoDate),
  statutory: field(z.boolean()),
  additionalInsured: field(z.boolean()),
  waiverOfSubrogation: field(z.boolean()),
  limits: z.array(z.object({ limitName: z.string(), amount: field(z.number().nonnegative()) })),
});

export const CertificateSchema = z.object({
  insuredName: field(z.string()),
  certificateHolder: field(z.string()),
  producer: field(z.string()),
  issueDate: field(isoDate),
  policies: z.array(PolicySchema),
  descriptionOfOperations: z.string().nullable(),
});

export const EndorsementSchema = z.object({
  endorsementType: field(z.string()),
  coverageType: field(z.string()),
  policyNumber: field(z.string()),
  formNumber: field(z.string()),
  namedParty: field(z.string()),
  effectiveDate: field(isoDate),
});

export type Field<T> = { value: T | null; confidence: number };
export type CertificateExtraction = z.infer<typeof CertificateSchema>;
export type EndorsementExtraction = z.infer<typeof EndorsementSchema>;

// Stored on each document row.
export type StoredExtraction =
  | { kind: "CERTIFICATE"; ok: true; data: CertificateExtraction; model: string }
  | { kind: "ENDORSEMENT"; ok: true; data: EndorsementExtraction; model: string }
  | { kind: "CERTIFICATE" | "ENDORSEMENT"; ok: false; error: string };
