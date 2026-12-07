import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { franchisees, franchisors, locations } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { createLocation, setFranchiseeActive } from "@/lib/actions";
import { can, canAccessFranchisee } from "@/lib/permissions";
import { ActionForm } from "@/components/ActionForm";
import { PeopleSection } from "@/components/PeopleSection";

// One franchisee: its locations and its users.
// Visible to brokerage admins, its franchisor, and the franchisee itself.
export default async function FranchiseePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser("compliance.view");

  const franchisee = await db.query.franchisees.findFirst({ where: eq(franchisees.id, id) });
  if (!franchisee || !canAccessFranchisee(user, franchisee)) notFound();
  const franchisor = await db.query.franchisors.findFirst({ where: eq(franchisors.id, franchisee.franchisorId) });

  const locs = await db
    .select()
    .from(locations)
    .where(eq(locations.franchiseeId, id))
    .orderBy(asc(locations.unitNumber), asc(locations.address));

  const admin = can(user, "franchisee.manage");

  return (
    <>
      {user.role !== "FRANCHISEE" && (
        <div className="crumbs">
          {user.role === "BROKERAGE_ADMIN" && <><Link href="/franchisors">Franchisors</Link> / </>}
          <Link href={`/franchisors/${franchisee.franchisorId}`}>{franchisor?.name}</Link> /
        </div>
      )}
      <h1>
        {franchisee.legalName}{" "}
        {!franchisee.active && <span className="badge off">Inactive</span>}
      </h1>
      <p className="muted">
        Franchise of {franchisor?.name} · Reminder email: {franchisee.contactEmail}
      </p>
      {admin && (
        <ActionForm
          action={setFranchiseeActive}
          submitLabel={franchisee.active ? "Deactivate franchisee" : "Reactivate franchisee"}
          inline
          variant={franchisee.active ? "danger" : "link"}
        >
          <input type="hidden" name="franchiseeId" value={id} />
          <input type="hidden" name="active" value={franchisee.active ? "false" : "true"} />
        </ActionForm>
      )}

      <h2>Locations</h2>
      <table>
        <thead>
          <tr><th>Unit</th><th>Address</th><th>Open date</th></tr>
        </thead>
        <tbody>
          {locs.map((l) => (
            <tr key={l.id}>
              <td>{l.unitNumber ?? "—"}</td>
              <td>{l.address}</td>
              <td>{l.openDate ? l.openDate.toLocaleDateString("en-US", { timeZone: "UTC" }) : "—"}</td>
            </tr>
          ))}
          {locs.length === 0 && <tr><td colSpan={3} className="muted">No locations yet.</td></tr>}
        </tbody>
      </table>

      {admin && (
        <>
          <h3>Add a location</h3>
          <ActionForm action={createLocation} submitLabel="Add location">
            <input type="hidden" name="franchiseeId" value={id} />
            <label htmlFor="unitNumber">Unit number (optional)</label>
            <input id="unitNumber" name="unitNumber" />
            <label htmlFor="address">Address</label>
            <input id="address" name="address" required />
            <label htmlFor="openDate">Open date (optional)</label>
            <input id="openDate" name="openDate" type="date" />
          </ActionForm>
        </>
      )}

      <PeopleSection
        viewer={user}
        title="Franchisee users"
        role="FRANCHISEE"
        franchisorId={franchisee.franchisorId}
        franchiseeId={id}
      />
    </>
  );
}
