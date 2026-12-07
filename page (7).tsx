import Link from "next/link";
import { asc, count, eq } from "drizzle-orm";
import { franchisees, franchisors } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { createFranchisor } from "@/lib/actions";
import { ActionForm } from "@/components/ActionForm";

// Brokerage admins only: every franchisor, and a form to add one.
export default async function FranchisorsPage() {
  await requireUser("franchisor.manage");

  const rows = await db
    .select({
      id: franchisors.id,
      name: franchisors.name,
      active: franchisors.active,
      franchiseeCount: count(franchisees.id),
    })
    .from(franchisors)
    .leftJoin(franchisees, eq(franchisees.franchisorId, franchisors.id))
    .groupBy(franchisors.id)
    .orderBy(asc(franchisors.name));

  return (
    <>
      <h1>Franchisors</h1>
      <table>
        <thead>
          <tr><th>Franchisor</th><th>Franchisees</th><th>Status</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><Link href={`/franchisors/${r.id}`}>{r.name}</Link></td>
              <td>{r.franchiseeCount}</td>
              <td>{r.active ? <span className="badge">Active</span> : <span className="badge off">Inactive</span>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={3} className="muted">No franchisors yet.</td></tr>}
        </tbody>
      </table>

      <h2>Add a franchisor</h2>
      <ActionForm action={createFranchisor} submitLabel="Add franchisor">
        <label htmlFor="name">Franchisor name</label>
        <input id="name" name="name" required />
      </ActionForm>
    </>
  );
}
