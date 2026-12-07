import "server-only";
import { and, eq, lt } from "drizzle-orm";
import { documents, submissions } from "@/db/schema";
import { db } from "../db";
import { recordAudit } from "../audit";
import { getFile } from "../storage";
import { recheckFranchisee, safely } from "../compliance-db";
import { loadCoverageLines } from "../requirements-db";
import { notifyUploadProcessed } from "../email/notify";
import type { CoverageLine } from "../coverage";
import { ReadError, readCertificateWithClaude, readEndorsementWithClaude } from "./claude";
import { confidenceThreshold, flattenCertificate, flattenEndorsement } from "./fields";
import { sampleCertificate, sampleEndorsement } from "./sample";
import type { StoredExtraction } from "./types";

// READER=sample uses fake readings (development only). Otherwise Claude.
function useSample(): boolean {
  if (process.env.READER === "sample") {
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_SAMPLE_READER !== "true") {
      throw new Error("READER=sample is not allowed in production");
    }
    return true;
  }
  return false;
}

async function readOne(doc: typeof documents.$inferSelect, lines: CoverageLine[]): Promise<StoredExtraction> {
  try {
    if (useSample()) {
      // File name containing "unclear" gives uncertain readings; "unreadable" fails.
      if (/unreadable/i.test(doc.fileName)) throw new ReadError("Sample reader: unreadable file.");
      return doc.kind === "CERTIFICATE"
        ? { kind: "CERTIFICATE", ok: true, data: sampleCertificate(/unclear/i.test(doc.fileName) ? "uncertain" : "clean"), model: "sample" }
        : { kind: "ENDORSEMENT", ok: true, data: sampleEndorsement(), model: "sample" };
    }
    const bytes = await getFile(doc.storageKey);
    if (doc.kind === "CERTIFICATE") {
      const r = await readCertificateWithClaude(bytes, doc.mimeType, lines);
      return { kind: "CERTIFICATE", ok: true, ...r };
    }
    const r = await readEndorsementWithClaude(bytes, doc.mimeType, lines);
    return { kind: "ENDORSEMENT", ok: true, ...r };
  } catch (e) {
    const message = e instanceof ReadError ? e.message : "The document couldn't be read.";
    if (!(e instanceof ReadError)) console.error("Reading failed", doc.id, e);
    return { kind: doc.kind, ok: false, error: message };
  }
}

export function uncertainCount(x: StoredExtraction): number {
  if (!x.ok) return 0;
  const t = confidenceThreshold();
  const fields = x.kind === "CERTIFICATE" ? flattenCertificate(x.data, t) : flattenEndorsement(x.data, t);
  return fields.filter((f) => f.uncertain).length;
}

// Reads every document in a submission, then sets its status:
// all clear -> READY; anything uncertain or unreadable -> NEEDS_REVIEW.
export async function processSubmission(submissionId: string): Promise<void> {
  const sub = await db.query.submissions.findFirst({ where: eq(submissions.id, submissionId), with: { documents: true } });
  if (!sub || sub.status !== "READING") return;

  const lines = await loadCoverageLines(sub.franchisorId);
  let failed: string | null = null;
  let uncertain = 0;
  for (const doc of sub.documents) {
    const result = await readOne(doc, lines);
    await db.update(documents).set({ extraction: result, readAt: new Date() }).where(eq(documents.id, doc.id));
    if (!result.ok) failed ??= `${doc.fileName}: ${result.error}`;
    else uncertain += uncertainCount(result);
  }

  const status = failed || uncertain > 0 ? "NEEDS_REVIEW" : "READY";
  await db
    .update(submissions)
    .set({ status, readError: failed })
    .where(and(eq(submissions.id, sub.id), eq(submissions.status, "READING")));
  await recordAudit({
    actorId: null,
    franchisorId: sub.franchisorId,
    action: status === "READY" ? "submission.read_ok" : "submission.needs_review",
    entityType: "Submission",
    entityId: sub.id,
    details: { uncertain, failed },
  });
  if (status === "READY") await safely(() => recheckFranchisee(sub.franchiseeId, { trigger: "upload" }));
  await safely(() => notifyUploadProcessed(sub.id));
}

// Picks up submissions left in READING (e.g. the server restarted mid-read).
export async function processStuckSubmissions(olderThanMinutes = 10): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000);
  const stuck = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(and(eq(submissions.status, "READING"), lt(submissions.updatedAt, cutoff)));
  for (const s of stuck) await processSubmission(s.id);
  return stuck.length;
}
