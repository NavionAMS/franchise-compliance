import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { deficiencies, franchisees, franchisors, locations } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { createFranchisee } from "@/lib/actions";
import { can, canAccessFranchisor } from "@/lib/permissions";
import { ActionForm } from "@/components/ActionForm";
import { PeopleSection } from "@/components/PeopleSection";

// One franchisor: its franchisees and its franchisor users.
// Visible to brokerage admins and to that franchisor's own users.
export default async function FranchisorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser("compliance.view");
  if (user.role === "FRANCHISEE" || !canAccessFranchisor(user, id)) notFound();

  const franchisor = await db.query.franchisors.findFirst({ where: eq(franchisors.id, id) });
  if (!franchisor) notFound();

  const rows = await db
    .select({
      id: franchisees.id,
      legalName: franchisees.legalName,
      contactEmail: franchisees.contactEmail,
      active: franchisees.active,
      locationCount: count(locations.id),
    })
    .from(franchisees)
    .leftJoin(locations, eq(locations.franchiseeId, franchisees.id))
    .where(eq(franchisees.franchisorId, id))
    .groupBy(franchisees.id)
    .orderBy(asc(franchisees.legalName));

  // Open + confirmed deficiencies per franchisee.
  const open = await db
    .select({ franchiseeId: deficiencies.franchiseeId, n: count() })
    .from(deficiencies)
    .where(and(eq(deficiencies.franchisorId, id), inArray(deficiencies.status, ["OPEN", "APPROVED"])))
    .groupBy(deficiencies.franchiseeId);
  const openBy = new Map(open.map((o) => [o.franchiseeId, o.n]));

  return (
    <>
      {user.role === "BROKERAGE_ADMIN" && (
        <div className="crumbs"><Link href="/franchisors">Franchisors</Link> /</div>
      )}
      <h1>{franchisor.name}</h1>
      <p>
        <Link href={`/franchisors/${id}/requirements`}>Insurance requirements →</Link>
        {user.role === "BROKERAGE_ADMIN" && (
          <>
            {"  ·  "}
            <Link href={`/franchisors/${id}/dashboard`}>Compliance dashboard →</Link>
          </>
        )}
      </p>

      <h2>Franchisees</h2>
      <table>
        <thead>
          <tr><th>Franchisee</th><th>Contact</th><th>Locations</th><th>Deficiencies</th><th>Status</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><Link href={`/franchisees/${r.id}`}>{r.legalName}</Link></td>
              <td>{r.contactEmail}</td>
              <td>{r.locationCount}</td>
              <td>{openBy.get(r.id) ? <span className="badge off">{openBy.get(r.id)}</span> : "—"}</td>
              <td>{r.active ? <span className="badge">Active</span> : <span className="badge off">Inactive</span>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={5} className="muted">No franchisees yet.</td></tr>}
        </tbody>
      </table>

      {can(user, "franchisee.manage") && (
        <>
          <h3>Add a franchisee</h3>
          <ActionForm action={createFranchisee} submitLabel="Add franchisee">
            <input type="hidden" name="franchisorId" value={id} />
            <label htmlFor="legalName">Legal name</label>
            <input id="legalName" name="legalName" required />
            <label htmlFor="contactEmail">Contact email (for reminders)</label>
            <input id="contactEmail" name="contactEmail" type="email" required />
          </ActionForm>
        </>
      )}

      <PeopleSection viewer={user} title="Franchisor users" role="FRANCHISOR" franchisorId={id} franchiseeId={null} />
    </>
  );
}
