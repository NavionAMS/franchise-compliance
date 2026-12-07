import "server-only";
import { and, eq } from "drizzle-orm";
import { franchisees, franchisors, locations, reminderLog } from "@/db/schema";
import { db } from "./db";
import { recordAudit } from "./audit";
import { daysBetween, reminderStage, requiredPolicies } from "./compliance";
import { evidenceFor, recheckFranchisor, safely } from "./compliance-db";
import { loadCoverageLines, loadRuleSets } from "./requirements-db";
import { resolveRequirements } from "./requirements";
import { appUrl, flushEmails, franchiseeRecipients, franchisorRecipients, queueEmail } from "./email/outbox";
import { locationLabel } from "./email/notify";
import * as T from "./email/templates";

export const todayUtc = () => new Date().toISOString().slice(0, 10);

type Item = T.ExpiryLine & { coverage: string; policyNumber: string; expires: string; locations: string[] };

// Policies counted for each active franchisee's required coverage, merged
// across locations (one policy often covers several locations).
async function franchiseePolicies(franchisorId: string) {
  const [sets, lines] = await Promise.all([loadRuleSets(franchisorId), loadCoverageLines(franchisorId)]);
  const fs = await db
    .select()
    .from(franchisees)
    .where(and(eq(franchisees.franchisorId, franchisorId), eq(franchisees.active, true)));
  const out: { franchisee: typeof franchisees.$inferSelect; items: Item[] }[] = [];
  for (const f of fs) {
    const byKey = new Map<string, Item>();
    for (const loc of await db.select().from(locations).where(eq(locations.franchiseeId, f.id))) {
      const eff = resolveRequirements(sets, { locationId: loc.id, brandId: loc.brandId, sizeTierId: f.sizeTierId });
      for (const p of requiredPolicies(eff, await evidenceFor(loc.id), lines)) {
        const key = `${p.coverageType}|${p.policyNumber}|${p.expirationDate}`;
        const item = byKey.get(key) ?? {
          coverage: p.coverageType,
          policyNumber: p.policyNumber,
          expires: p.expirationDate,
          franchisee: f.legalName,
          locations: [],
        };
        item.locations.push(locationLabel(loc));
        byKey.set(key, item);
      }
    }
    out.push({ franchisee: f, items: [...byKey.values()] });
  }
  return out;
}

// Records that a reminder stage was sent; false if it already had been.
async function claim(franchiseeId: string, i: Item, stage: string): Promise<boolean> {
  const [row] = await db
    .insert(reminderLog)
    .values({ franchiseeId, coverageType: i.coverage, policyNumber: i.policyNumber, expirationDate: i.expires, stage })
    .onConflictDoNothing()
    .returning({ id: reminderLog.id });
  return !!row;
}

const monthName = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

function endOfNextMonth(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0)).toISOString().slice(0, 10);
}

export type DailySummary = { today: string; reminders: number; lapses: number; monthly: number; sent: number; failed: number };

// The daily job:
//  1. re-checks every franchisee (catches policies that expired overnight),
//  2. sends franchisees their 90/60/30/10/0-day reminders (each once),
//  3. tells franchisors about lapsed coverage with no renewal (once each),
//  4. sends each franchisor its monthly expiration list (first run each month),
//  5. sends everything waiting in the outbox.
export async function runDaily(today = todayUtc()): Promise<DailySummary> {
  const summary: DailySummary = { today, reminders: 0, lapses: 0, monthly: 0, sent: 0, failed: 0 };
  const active = await db.select().from(franchisors).where(eq(franchisors.active, true));

  for (const fr of active) {
    await safely(() => recheckFranchisor(fr.id, "daily", today));
    const all = await franchiseePolicies(fr.id);
    const franchisorTo = await franchisorRecipients(fr.id);

    for (const { franchisee: f, items } of all) {
      // Reminders to the franchisee only, grouped by days left.
      const due = new Map<number, Item[]>();
      for (const i of items) {
        const left = daysBetween(today, i.expires);
        const stage = reminderStage(left);
        if (stage === null) continue;
        if (await claim(f.id, i, String(stage))) due.set(left, [...(due.get(left) ?? []), i]);
      }
      for (const [left, list] of due) {
        summary.reminders += await queueEmail(
          await franchiseeRecipients(f.id),
          T.expirationReminder({ franchisor: fr.name, days: left, items: list, url: appUrl(`/franchisees/${f.id}`) }),
          { kind: "expiration_reminder", franchisorId: fr.id, franchiseeId: f.id },
        );
      }

      // Lapse notice to the franchisor: expired before today, no renewal counted.
      const lapsed: Item[] = [];
      for (const i of items) if (daysBetween(today, i.expires) < 0 && (await claim(f.id, i, "lapse"))) lapsed.push(i);
      if (lapsed.length) {
        summary.lapses += await queueEmail(
          franchisorTo,
          T.lapseNotice({ franchisee: f.legalName, items: lapsed, url: appUrl(`/franchisees/${f.id}`) }),
          { kind: "lapse_notice", franchisorId: fr.id, franchiseeId: f.id },
        );
      }
    }

    // Monthly list: sent on the first run of each month (dedupe key per month).
    const until = endOfNextMonth(today);
    const flat = all.flatMap(({ items }) => items.flatMap((i) => i.locations.map((location) => ({ ...i, location }))));
    const upcoming = flat.filter((i) => i.expires >= today && i.expires <= until).sort((a, b) => a.expires.localeCompare(b.expires));
    const lapsedAll = flat.filter((i) => i.expires < today).sort((a, b) => a.expires.localeCompare(b.expires));
    summary.monthly += await queueEmail(
      franchisorTo,
      T.monthlyExpirations({ franchisor: fr.name, month: monthName(today), upcoming, lapsed: lapsedAll, url: appUrl("/dashboard") }),
      { kind: "monthly_expirations", franchisorId: fr.id, franchiseeId: null },
      `monthly:${fr.id}:${today.slice(0, 7)}`,
    );
  }

  const r = await flushEmails(500);
  summary.sent = r.sent;
  summary.failed = r.failed;
  await recordAudit({ actorId: null, franchisorId: null, action: "job.daily", entityType: "Job", details: summary });
  return summary;
}
