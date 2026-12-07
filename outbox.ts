import "server-only";
import { and, eq, inArray, lte, lt } from "drizzle-orm";
import nodemailer, { type Transporter } from "nodemailer";
import { emails, franchisees, users } from "@/db/schema";
import { db } from "../db";
import type { Rendered } from "./templates";

export function appUrl(path = ""): string {
  return `${(process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "")}${path}`;
}

// Who gets franchisor emails: the franchisor's active users.
export async function franchisorRecipients(franchisorId: string): Promise<string[]> {
  const rows = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.franchisorId, franchisorId), eq(users.role, "FRANCHISOR"), eq(users.active, true)));
  return [...new Set(rows.map((r) => r.email))];
}

// Who gets franchisee emails: the reminder email on file plus the
// franchisee's active users.
export async function franchiseeRecipients(franchiseeId: string): Promise<string[]> {
  const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, franchiseeId) });
  if (!f || !f.active) return [];
  const rows = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.franchiseeId, franchiseeId), eq(users.active, true)));
  return [...new Set([f.contactEmail.toLowerCase(), ...rows.map((r) => r.email)])];
}

type Meta = { kind: string; franchisorId: string | null; franchiseeId: string | null };

// Puts one email per recipient in the outbox. With a dedupe key, an email
// that was already created is never created again. Returns how many were added.
export async function queueEmail(to: string[], msg: Rendered, meta: Meta, dedupeKey?: string): Promise<number> {
  let n = 0;
  for (const address of to) {
    const [row] = await db
      .insert(emails)
      .values({
        ...meta,
        toAddress: address,
        ...msg,
        dedupeKey: dedupeKey ? `${dedupeKey}|${address}` : null,
      })
      .onConflictDoNothing()
      .returning({ id: emails.id });
    if (row) n++;
  }
  return n;
}

// For messages that can change several times in a row (the franchisor going
// through a deficiency list): replaces a not-yet-sent email of the same kind
// to the same person with the latest version, and waits `delayMinutes` so
// only the final list is sent.
export async function queueCoalescedEmail(to: string[], msg: Rendered, meta: Meta, delayMinutes = 10): Promise<void> {
  const sendAfter = new Date(Date.now() + delayMinutes * 60_000);
  for (const address of to) {
    const pending = await db
      .select({ id: emails.id })
      .from(emails)
      .where(
        and(
          eq(emails.kind, meta.kind),
          eq(emails.toAddress, address),
          eq(emails.status, "PENDING"),
          meta.franchiseeId ? eq(emails.franchiseeId, meta.franchiseeId) : undefined,
        ),
      )
      .limit(1);
    if (pending[0]) {
      await db.update(emails).set({ ...msg, sendAfter }).where(eq(emails.id, pending[0].id));
    } else {
      await db.insert(emails).values({ ...meta, toAddress: address, ...msg, sendAfter });
    }
  }
}

// ---------- Sending ----------

const MAX_ATTEMPTS = 5;

let transporter: Transporter | null = null;
function transport(): Transporter | "log" {
  const mode = process.env.EMAIL_TRANSPORT || (process.env.SMTP_URL ? "smtp" : "log");
  if (mode === "log") return "log";
  if (!process.env.SMTP_URL) throw new Error("SMTP_URL is not set");
  transporter ??= nodemailer.createTransport(process.env.SMTP_URL);
  return transporter;
}

// Sends due emails from the outbox. In "log" mode (development) emails are
// printed instead of sent and marked as sent.
export async function flushEmails(limit = 100): Promise<{ sent: number; failed: number }> {
  const due = await db
    .select()
    .from(emails)
    .where(and(eq(emails.status, "PENDING"), lte(emails.sendAfter, new Date()), lt(emails.attempts, MAX_ATTEMPTS)))
    .limit(limit);
  let sent = 0;
  let failed = 0;
  const t = due.length ? transport() : "log";
  for (const e of due) {
    try {
      if (t === "log") {
        console.log(`[email] to=${e.toAddress} subject=${JSON.stringify(e.subject)}`);
      } else {
        await t.sendMail({
          from: process.env.EMAIL_FROM || "compliance@localhost",
          to: e.toAddress,
          subject: e.subject,
          text: e.text,
          html: e.html,
        });
      }
      await db.update(emails).set({ status: "SENT", sentAt: new Date(), attempts: e.attempts + 1 }).where(eq(emails.id, e.id));
      sent++;
    } catch (err) {
      const attempts = e.attempts + 1;
      await db
        .update(emails)
        .set({
          attempts,
          lastError: String(err).slice(0, 500),
          status: attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
          // Back off: 5, 10, 20, 40 minutes.
          sendAfter: new Date(Date.now() + 5 * 60_000 * 2 ** (attempts - 1)),
        })
        .where(eq(emails.id, e.id));
      failed++;
    }
  }
  return { sent, failed };
}

export async function retryFailed(ids: string[]) {
  if (!ids.length) return;
  await db.update(emails).set({ status: "PENDING", attempts: 0, sendAfter: new Date() }).where(inArray(emails.id, ids));
}
