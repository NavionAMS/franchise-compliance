// Turns the tenant rules in permissions.ts into database filters.
import { and, eq, type SQL } from "drizzle-orm";
import { auditLog, franchisees } from "@/db/schema";
import { franchiseeScope, franchisorScope, type SessionUser } from "./permissions";

export function franchiseeWhere(user: SessionUser): SQL | undefined {
  const s = franchiseeScope(user);
  return and(
    s.franchisorId ? eq(franchisees.franchisorId, s.franchisorId) : undefined,
    s.id ? eq(franchisees.id, s.id) : undefined,
  );
}

export function auditWhere(user: SessionUser): SQL | undefined {
  const s = franchisorScope(user);
  return s.franchisorId ? eq(auditLog.franchisorId, s.franchisorId) : undefined;
}
