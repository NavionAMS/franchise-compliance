import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { COVERAGE_TYPES, ENDORSEMENT_TYPES, type CoverageLine } from "../coverage";
import { CertificateSchema, EndorsementSchema, type CertificateExtraction, type EndorsementExtraction } from "./types";

// Reads certificates and endorsements with Claude. The model must answer by
// calling a "record" tool whose input follows a fixed schema; the answer is
// then checked against the same schema with zod before it's used.

export const DEFAULT_MODEL = "claude-sonnet-5-5";

type Json = Record<string, unknown>;
const conf = { type: "number", minimum: 0, maximum: 1, description: "How sure you are this value is read correctly (0 to 1)." };
const field = (value: Json, description: string): Json => ({
  type: "object",
  description,
  properties: { value: { anyOf: [value, { type: "null" }] }, confidence: conf },
  required: ["value", "confidence"],
});
const str = { type: "string" };
const date = { type: "string", description: "YYYY-MM-DD" };
const bool = { type: "boolean" };

const coverageNames = COVERAGE_TYPES.join(", ");

const certificateTool: Anthropic.Tool = {
  name: "record_certificate",
  description: "Record what the certificate of insurance shows.",
  input_schema: {
    type: "object",
    properties: {
      insuredName: field(str, "The named insured."),
      certificateHolder: field(str, "Certificate holder name and address."),
      producer: field(str, "Producer / agency."),
      issueDate: field(date, "Date the certificate was issued."),
      policies: {
        type: "array",
        description: "One entry per policy listed on the certificate.",
        items: {
          type: "object",
          properties: {
            coverageType: field(str, `Coverage. Use one of these names when it fits: ${coverageNames}; otherwise the name as printed.`),
            carrier: field(str, "Insurer name (look up the insurer letter in the insurers list)."),
            policyNumber: field(str, "Policy number."),
            effectiveDate: field(date, "Policy effective date."),
            expirationDate: field(date, "Policy expiration date."),
            statutory: field(bool, "Workers comp: is the PER STATUTE box marked? null if not applicable."),
            additionalInsured: field(bool, "Is the ADDL INSD column marked for this policy? null if not shown."),
            waiverOfSubrogation: field(bool, "Is the SUBR WVD column marked for this policy? null if not shown."),
            limits: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  limitName: { type: "string", description: "Limit label as printed, e.g. Each occurrence." },
                  amount: field({ type: "number" }, "Limit amount in whole dollars."),
                },
                required: ["limitName", "amount"],
              },
            },
          },
          required: [
            "coverageType",
            "carrier",
            "policyNumber",
            "effectiveDate",
            "expirationDate",
            "statutory",
            "additionalInsured",
            "waiverOfSubrogation",
            "limits",
          ],
        },
      },
      descriptionOfOperations: { anyOf: [str, { type: "null" }], description: "Text of the description of operations box." },
    },
    required: ["insuredName", "certificateHolder", "producer", "issueDate", "policies", "descriptionOfOperations"],
  },
};

const endorsementTool: Anthropic.Tool = {
  name: "record_endorsement",
  description: "Record what the insurance policy endorsement shows.",
  input_schema: {
    type: "object",
    properties: {
      endorsementType: field(str, `Type, using one of: ${[...ENDORSEMENT_TYPES, "Other"].join(", ")}.`),
      coverageType: field(str, `Coverage it modifies. Use one of these names when it fits: ${coverageNames}; otherwise the name as printed.`),
      policyNumber: field(str, "Policy number the endorsement attaches to."),
      formNumber: field(str, "Endorsement form number, e.g. CG 20 26 04 13."),
      namedParty: field(str, "Person or organization named (e.g. the additional insured)."),
      effectiveDate: field(date, "Endorsement effective date."),
    },
    required: ["endorsementType", "coverageType", "policyNumber", "formNumber", "namedParty", "effectiveDate"],
  },
};

const SYSTEM = `You read insurance documents for a compliance system.
Report only what is printed on the document. Never guess or fill in a value that isn't there: use null.
Give each value an honest confidence from 0 to 1. Use a low confidence when text is blurry, cut off, handwritten, ambiguous, or you had to interpret it.
Amounts are whole dollars (1,000,000 -> 1000000). Dates are YYYY-MM-DD.
If the document is not the expected kind of document, return null values with confidence 0.`;

export class ReadError extends Error {}

function block(bytes: Buffer, mimeType: string): Anthropic.ContentBlockParam {
  const data = bytes.toString("base64");
  if (mimeType === "application/pdf") {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
  }
  return { type: "image", source: { type: "base64", media_type: mimeType as "image/png" | "image/jpeg", data } };
}

async function call(tool: Anthropic.Tool, prompt: string, bytes: Buffer, mimeType: string): Promise<{ input: unknown; model: string }> {
  if (!process.env.ANTHROPIC_API_KEY) throw new ReadError("Reading is not set up (ANTHROPIC_API_KEY is missing).");
  const client = new Anthropic();
  const model = process.env.ANTHROPIC_MODEL || DEFAULT_MODEL;
  const res = await client.messages.create({
    model,
    max_tokens: 8000,
    system: SYSTEM,
    tools: [tool],
    tool_choice: { type: "tool", name: tool.name },
    messages: [{ role: "user", content: [block(bytes, mimeType), { type: "text", text: prompt }] }],
  });
  const use = res.content.find((c) => c.type === "tool_use");
  if (!use || use.type !== "tool_use") throw new ReadError("The reader returned no result.");
  return { input: use.input, model };
}

// Tells the reader about a franchisor's own coverage lines so it reports them
// under the franchisor's names.
function linesNote(lines: CoverageLine[]): string {
  if (!lines.length) return "";
  const list = lines.map((l) => (l.aliases.length ? `${l.name} (may be printed as ${l.aliases.join(", ")})` : l.name)).join("; ");
  return ` This franchisor also tracks these coverages; when a policy is one of them, use this name: ${list}.`;
}

export async function readCertificateWithClaude(
  bytes: Buffer,
  mimeType: string,
  lines: CoverageLine[] = [],
): Promise<{ data: CertificateExtraction; model: string }> {
  const { input, model } = await call(
    certificateTool,
    "This should be a certificate of insurance (usually ACORD 25). Record what it shows. Include every policy listed, including any in the description of operations or an attached schedule." +
      linesNote(lines),
    bytes,
    mimeType,
  );
  const parsed = CertificateSchema.safeParse(input);
  if (!parsed.success) throw new ReadError(`The reading didn't match the expected format: ${parsed.error.issues[0]?.message}`);
  return { data: parsed.data, model };
}

export async function readEndorsementWithClaude(
  bytes: Buffer,
  mimeType: string,
  lines: CoverageLine[] = [],
): Promise<{ data: EndorsementExtraction; model: string }> {
  const { input, model } = await call(
    endorsementTool,
    "This should be an insurance policy endorsement (for example additional insured or waiver of subrogation). Record what it shows." +
      linesNote(lines),
    bytes,
    mimeType,
  );
  const parsed = EndorsementSchema.safeParse(input);
  if (!parsed.success) throw new ReadError(`The reading didn't match the expected format: ${parsed.error.issues[0]?.message}`);
  return { data: parsed.data, model };
}
