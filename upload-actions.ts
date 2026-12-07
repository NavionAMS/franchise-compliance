"use server";
// Server actions for step 4: franchisees upload certificates and
// endorsements; franchisors review uncertain readings. Nobody can type in
// or change a value: the franchisor accepts each uncertain reading or asks
// for a new upload.
import { createHash } from "node:crypto";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { documents, locations, submissionLocations, submissions } from "@/db/schema";
import { db } from "./db";
import { recordAudit } from "./audit";
import { actor, DENIED, isResult, type ActionResult } from "./action-helpers";
import type { CurrentUser } from "./auth";
import { canAccessFranchisor } from "./permissions";
import { checkFile, cleanFileName, MAX_ENDORSEMENTS } from "./file-check";
import { putFile } from "./storage";
import { processSubmission } from "./reading/process";
import { recheckFranchisee, safely } from "./compliance-db";
import { notifyReuploadRequested } from "./email/notify";
import { confidenceThreshold, flattenCertificate, flattenEndorsement } from "./reading/fields";
import type { StoredExtraction } from "./reading/types";

const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

const isFile = (v: FormDataEntryValue | null): v is File => typeof v === "object" && v !== null && v.size > 0;

export async function uploadSubmission(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("certificate.upload");
  if (isResult(user)) return user;
  if (!user.franchiseeId || !user.franchisorId) return DENIED;

  const certificate = fd.get("certificate");
  if (!isFile(certificate)) return { error: "Choose the certificate file to upload." };
  const endorsements = fd.getAll("endorsements").filter(isFile);
  if (endorsements.length > MAX_ENDORSEMENTS) return { error: `Upload at most ${MAX_ENDORSEMENTS} endorsements at a time.` };
  const all = [certificate, ...endorsements];
  if (all.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_BYTES) return { error: "The files add up to more than 25 MB." };

  // Locations covered: must be this franchisee's own.
  const ownLocations = await db
    .select({ id: locations.id })
    .from(locations)
    .where(eq(locations.franchiseeId, user.franchiseeId));
  const ownIds = new Set(ownLocations.map((l) => l.id));
  const locationIds = fd.getAll("locationIds").map(String);
  if (ownLocations.length > 0 && locationIds.length === 0) return { error: "Tick the locations this certificate covers." };
  if (locationIds.some((id) => !ownIds.has(id))) return DENIED;

  // Check every file before storing any.
  const checked: { file: File; bytes: Uint8Array; type: string; kind: "CERTIFICATE" | "ENDORSEMENT" }[] = [];
  for (const [i, file] of all.entries()) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const r = checkFile(cleanFileName(file.name), bytes);
    if (!r.ok) return { error: r.error };
    checked.push({ file, bytes, type: r.type, kind: i === 0 ? "CERTIFICATE" : "ENDORSEMENT" });
  }

  const stored: ((typeof checked)[number] & { storageKey: string; sha256: string })[] = [];
  for (const c of checked) {
    stored.push({
      ...c,
      storageKey: await putFile(user.franchisorId, c.bytes),
      sha256: createHash("sha256").update(c.bytes).digest("hex"),
    });
  }

  const franchisorId = user.franchisorId;
  const franchiseeId = user.franchiseeId;
  const sub = await db.transaction(async (tx) => {
    const [s] = await tx.insert(submissions).values({ franchisorId, franchiseeId, uploadedById: user.id }).returning();
    if (locationIds.length) await tx.insert(submissionLocations).values(locationIds.map((locationId) => ({ submissionId: s.id, locationId })));
    await tx.insert(documents).values(
      stored.map((d) => ({
        submissionId: s.id,
        franchisorId,
        kind: d.kind,
        fileName: cleanFileName(d.file.name),
        mimeType: d.type,
        sizeBytes: d.bytes.length,
        sha256: d.sha256,
        storageKey: d.storageKey,
      })),
    );
    await recordAudit(
      {
        actorId: user.id,
        franchisorId,
        action: "submission.upload",
        entityType: "Submission",
        entityId: s.id,
        details: { files: stored.map((d) => ({ name: cleanFileName(d.file.name), kind: d.kind, sha256: d.sha256 })), locationIds },
      },
      tx,
    );
    return s;
  });

  // Read in the background so the franchisee isn't kept waiting.
  after(() => processSubmission(sub.id));
  revalidatePath(`/franchisees/${franchiseeId}`);
  return { ok: "Uploaded. The documents are being read now; refresh in a minute to see the result." };
}

// ---------- Franchisor review ----------

async function reviewable(user: CurrentUser, id: string) {
  const sub = await db.query.submissions.findFirst({ where: eq(submissions.id, id), with: { documents: true } });
  if (!sub || !canAccessFranchisor(user, sub.franchisorId)) return null;
  return sub;
}

export async function acceptReadings(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("certificate.review");
  if (isResult(user)) return user;
  const sub = await reviewable(user, String(fd.get("submissionId") ?? ""));
  if (!sub) return DENIED;
  if (sub.status !== "NEEDS_REVIEW") return { error: "This upload is no longer waiting for review." };
  if (sub.readError) return { error: "A document couldn't be read, so it can't be accepted. Ask for a new upload instead." };

  const t = confidenceThreshold();
  const needed: string[] = [];
  for (const d of sub.documents) {
    const x = d.extraction as StoredExtraction | null;
    if (!x?.ok) return { error: "A document has no reading. Ask for a new upload instead." };
    const fields = x.kind === "CERTIFICATE" ? flattenCertificate(x.data, t) : flattenEndorsement(x.data, t);
    for (const f of fields) if (f.uncertain) needed.push(`${d.id}:${f.key}`);
  }
  const ticked = new Set(fd.getAll("accept").map(String));
  const missing = needed.filter((k) => !ticked.has(k));
  if (missing.length) return { error: `Tick each uncertain reading to accept it (${missing.length} not ticked), or ask for a new upload.` };

  const [updated] = await db
    .update(submissions)
    .set({ status: "READY", reviewedById: user.id, reviewedAt: new Date() })
    .where(and(eq(submissions.id, sub.id), eq(submissions.status, "NEEDS_REVIEW")))
    .returning();
  if (!updated) return { error: "This upload is no longer waiting for review." };
  await recordAudit({
    actorId: user.id,
    franchisorId: sub.franchisorId,
    action: "submission.accept_readings",
    entityType: "Submission",
    entityId: sub.id,
    details: { accepted: needed },
  });
  after(() => safely(() => recheckFranchisee(sub.franchiseeId, { trigger: "review" })));
  revalidatePath("/review", "layout");
  revalidatePath(`/franchisees/${sub.franchiseeId}`);
  return { ok: "Readings accepted." };
}

export async function requestReupload(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("certificate.review");
  if (isResult(user)) return user;
  const sub = await reviewable(user, String(fd.get("submissionId") ?? ""));
  if (!sub) return DENIED;
  const reason = String(fd.get("reason") ?? "").trim().slice(0, 1000);
  if (!reason) return { error: "Tell the franchisee what's wrong so they know what to upload." };
  if (sub.status !== "NEEDS_REVIEW") return { error: "This upload is no longer waiting for review." };

  const [updated] = await db
    .update(submissions)
    .set({ status: "REUPLOAD_REQUESTED", reuploadReason: reason, reviewedById: user.id, reviewedAt: new Date() })
    .where(and(eq(submissions.id, sub.id), eq(submissions.status, "NEEDS_REVIEW")))
    .returning();
  if (!updated) return { error: "This upload is no longer waiting for review." };
  await recordAudit({
    actorId: user.id,
    franchisorId: sub.franchisorId,
    action: "submission.request_reupload",
    entityType: "Submission",
    entityId: sub.id,
    details: { reason },
  });
  after(() => safely(() => notifyReuploadRequested(sub.id)));
  revalidatePath("/review", "layout");
  revalidatePath(`/franchisees/${sub.franchiseeId}`);
  return { ok: "Re-upload requested. The franchisee will see your note." };
}

