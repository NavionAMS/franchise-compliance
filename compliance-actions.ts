"use server";
// Server actions for step 5: the franchisor approves, edits or dismisses
// deficiencies; staff and franchisors can trigger a re-check.
import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { deficiencies, franchisees } from "@/db/schema";
import { db } from "./db";
import { recordAudit } from "./audit";
import { actor, DENIED, isResult, type ActionResult } from "./action-helpers";
import { canAccessFranchisee, canAccessFranchisor } from "./permissions";
import { after } from "next/server";
import { recheckFranchisee, safely } from "./compliance-db";
import { notifyDeficiencyListUpdated } from "./email/notify";

async function liveDeficiency(id: string) {
  return db.query.deficiencies.findFirst({ where: and(eq(deficiencies.id, id), ne(deficiencies.status, "RESOLVED")) });
}

async function decide(
  fd: FormData,
  change: (d: typeof deficiencies.$inferSelect) => { values: Partial<typeof deficiencies.$inferInsert>; action: string; ok: string } | ActionResult,
): Promise<ActionResult> {
  const user = await actor("deficiency.decide");
  if (isResult(user)) return user;
  const d = await liveDeficiency(String(fd.get("deficiencyId") ?? ""));
  if (!d) return { error: "This deficiency is no longer open." };
  if (!canAccessFranchisor(user, d.franchisorId)) return DENIED;
  const c = change(d);
  if (!("values" in c)) return c;
  await db
    .update(deficiencies)
    .set({ ...c.values, decidedById: user.id, decidedAt: new Date() })
    .where(eq(deficiencies.id, d.id));
  await recordAudit({
    actorId: user.id,
    franchisorId: d.franchisorId,
    action: c.action,
    entityType: "Deficiency",
    entityId: d.id,
    details: { item: d.item, ...c.values },
  });
  // Decision: the franchisee automatically gets the updated list.
  after(() => safely(() => notifyDeficiencyListUpdated(d.franchiseeId)));
  revalidatePath(`/franchisees/${d.franchiseeId}`);
  return { ok: c.ok };
}

export async function approveDeficiency(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return decide(fd, () => ({ values: { status: "APPROVED" }, action: "deficiency.approve", ok: "Approved." }));
}

export async function editDeficiency(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const text = String(fd.get("message") ?? "").trim().slice(0, 1000);
  return decide(fd, (d) =>
    !text
      ? { error: "Enter the wording the franchisee should see." }
      : {
          values: { status: "APPROVED", franchisorMessage: text === d.message ? null : text },
          action: "deficiency.edit",
          ok: "Saved and approved.",
        },
  );
}

export async function dismissDeficiency(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const reason = String(fd.get("reason") ?? "").trim().slice(0, 1000);
  return decide(fd, () =>
    !reason
      ? { error: "Say why this doesn't apply (for your records)." }
      : { values: { status: "DISMISSED", dismissReason: reason }, action: "deficiency.dismiss", ok: "Dismissed." },
  );
}

export async function reopenDeficiency(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return decide(fd, (d) =>
    d.status !== "DISMISSED"
      ? { error: "Only a dismissed deficiency can be reopened." }
      : { values: { status: "OPEN", dismissReason: null }, action: "deficiency.reopen", ok: "Reopened." },
  );
}

export async function recheckNow(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("franchisee.classify");
  if (isResult(user)) return user;
  const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, String(fd.get("franchiseeId") ?? "")) });
  if (!f || !canAccessFranchisee(user, f)) return DENIED;
  const r = await recheckFranchisee(f.id, { trigger: "manual" });
  revalidatePath(`/franchisees/${f.id}`);
  return { ok: `Re-checked: ${r.added} new, ${r.resolved} resolved.` };
}
