import { auditLog } from "@/db/schema";
import { db } from "./db";

export type AuditEntry = {
  actorId: string | null;
  franchisorId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: unknown;
};

// Append-only: the app never updates or deletes audit rows.
// Pass a transaction as `tx` to record the entry in the same transaction
// as the change it describes.
export async function recordAudit(
  entry: AuditEntry,
  tx: Pick<typeof db, "insert"> = db,
) {
  await tx.insert(auditLog).values({
    actorId: entry.actorId,
    franchisorId: entry.franchisorId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    details: entry.details ?? null,
  });
}
