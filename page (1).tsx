import Link from "next/link";
import { asc, desc, eq } from "drizzle-orm";
import { auditLog, franchisees, franchisors, users } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { auditWhere, franchiseeWhere } from "@/lib/scope";

// Placeholder dashboard until step 7: shows each user the franchisees
// (and activity) they are allowed to see.
export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const user = await requireUser("compliance.view");
  const { denied } = await searchParams;

  const visibleFranchisees = await db
    .select({
      id: franchisees.id,
      legalName: franchisees.legalName,
      contactEmail: franchisees.contactEmail,
      active: franchisees.active,
      franchisorName: franchisors.name,
    })
    .from(franchisees)
    .innerJoin(franchisors, eq(franchisees.franchisorId, franchisors.id))
    .where(franchiseeWhere(user))
    .orderBy(asc(franchisors.name), asc(franchisees.legalName));

  const showAudit = can(user, "audit.view");
  const audit = showAudit
    ? await db
        .select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, actorName: users.name })
        .from(auditLog)
        .leftJoin(users, eq(auditLog.actorId, users.id))
        .where(auditWhere(user))
        .orderBy(desc(auditLog.at))
        .limit(15)
    : [];

  return (
    <>
      <h1>Dashboard</h1>
      {denied && <p className="error">You don&apos;t have access to that page.</p>}

      <h2>Franchisees you can see</h2>
      <table>
        <thead>
          <tr><th>Franchisor</th><th>Franchisee</th><th>Contact</th><th>Status</th></tr>
        </thead>
        <tbody>
          {visibleFranchisees.map((f) => (
            <tr key={f.id}>
              <td>{f.franchisorName}</td>
              <td><Link href={`/franchisees/${f.id}`}>{f.legalName}</Link></td>
              <td>{f.contactEmail}</td>
              <td>{f.active ? <span className="badge">Active</span> : <span className="badge off">Inactive</span>}</td>
            </tr>
          ))}
          {visibleFranchisees.length === 0 && (
            <tr><td colSpan={4} className="muted">None yet.</td></tr>
          )}
        </tbody>
      </table>

      {showAudit && (
        <>
          <h2>Recent activity</h2>
          <table>
            <thead>
              <tr><th>When</th><th>Who</th><th>Action</th></tr>
            </thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id}>
                  <td>{a.at.toLocaleString("en-US")}</td>
                  <td>{a.actorName ?? "System"}</td>
                  <td>{a.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
