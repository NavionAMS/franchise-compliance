import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { brands, franchisees, franchisors, locations, sizeTiers } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { createLocation, setFranchiseeActive } from "@/lib/actions";
import { setFranchiseeSizeTier, setLocationBrand } from "@/lib/requirement-actions";
import { can, canAccessFranchisee } from "@/lib/permissions";
import { effectiveForFranchisee } from "@/lib/requirements-db";
import { SCOPE_LABEL, umbrellaCountsFor } from "@/lib/requirements";
import { formatDollars } from "@/lib/coverage";
import { ActionForm } from "@/components/ActionForm";
import { PeopleSection } from "@/components/PeopleSection";
import { Submissions } from "@/components/Submissions";
import { Compliance } from "@/components/Compliance";

// One franchisee: size, locations (with brand), the insurance requirements
// that apply to each location, and its users.
// Visible to brokerage admins, its franchisor, and the franchisee itself.
export default async function FranchiseePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser("compliance.view");

  const franchisee = await db.query.franchisees.findFirst({ where: eq(franchisees.id, id) });
  if (!franchisee || !canAccessFranchisee(user, franchisee)) notFound();
  const franchisor = await db.query.franchisors.findFirst({ where: eq(franchisors.id, franchisee.franchisorId) });

  const [locs, brandList, tierList, effective] = await Promise.all([
    db.select().from(locations).where(eq(locations.franchiseeId, id)).orderBy(asc(locations.unitNumber), asc(locations.address)),
    db.select().from(brands).where(eq(brands.franchisorId, franchisee.franchisorId)).orderBy(asc(brands.name)),
    db.select().from(sizeTiers).where(eq(sizeTiers.franchisorId, franchisee.franchisorId)).orderBy(asc(sizeTiers.name)),
    effectiveForFranchisee(id),
  ]);

  const admin = can(user, "franchisee.manage");
  const classify = can(user, "franchisee.classify");
  const tierName = tierList.find((t) => t.id === franchisee.sizeTierId)?.name;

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
        Franchise of {franchisor?.name} · Reminder email: {franchisee.contactEmail} · Size: {tierName ?? "not set"}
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

      {classify && tierList.length > 0 && (
        <>
          <h3>Franchisee size</h3>
          <ActionForm action={setFranchiseeSizeTier} submitLabel="Save size">
            <input type="hidden" name="franchiseeId" value={id} />
            <select name="sizeTierId" defaultValue={franchisee.sizeTierId ?? ""} aria-label="Franchisee size">
              <option value="">Not set</option>
              {tierList.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </ActionForm>
        </>
      )}

      <h2>Locations</h2>
      <table>
        <thead>
          <tr><th>Unit</th><th>Address</th><th>Open date</th><th>Brand</th></tr>
        </thead>
        <tbody>
          {locs.map((l) => (
            <tr key={l.id}>
              <td>{l.unitNumber ?? "—"}</td>
              <td>{l.address}</td>
              <td>{l.openDate ? l.openDate.toLocaleDateString("en-US", { timeZone: "UTC" }) : "—"}</td>
              <td>
                {classify && brandList.length > 0 ? (
                  <ActionForm action={setLocationBrand} submitLabel="Save" inline variant="link">
                    <input type="hidden" name="locationId" value={l.id} />
                    <select name="brandId" defaultValue={l.brandId ?? ""} aria-label="Brand" style={{ width: "auto", marginRight: 8 }}>
                      <option value="">None</option>
                      {brandList.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  </ActionForm>
                ) : (
                  brandList.find((b) => b.id === l.brandId)?.name ?? "—"
                )}
              </td>
            </tr>
          ))}
          {locs.length === 0 && <tr><td colSpan={4} className="muted">No locations yet.</td></tr>}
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

      <Compliance
        viewer={user}
        franchiseeId={id}
        labels={new Map(effective.map((e) => [e.locationId, e.label]))}
        hasRequirements={new Map(effective.map((e) => [e.locationId, e.effective.coverages.length > 0]))}
      />

      <Submissions
        franchiseeId={id}
        canUpload={can(user, "certificate.upload") && user.franchiseeId === id && franchisee.active}
        canReview={can(user, "certificate.review")}
        locations={locs.map((l) => ({ id: l.id, label: l.unitNumber ? `Unit ${l.unitNumber} · ${l.address}` : l.address }))}
      />

      <h2>Insurance requirements that apply</h2>
      {effective.length === 0 && <p className="muted">Add a location to see its requirements.</p>}
      {effective.map(({ locationId, label, effective: e }) => (
        <section key={locationId}>
          <h3>{label}</h3>
          {e.coverages.length === 0 ? (
            <p className="muted">No requirements set yet.</p>
          ) : (
            <table>
              <thead>
                <tr><th>Coverage</th><th>Minimum limits</th><th>Rule from</th></tr>
              </thead>
              <tbody>
                {e.coverages.map((c) => (
                  <tr key={c.coverageType}>
                    <td>{c.coverageType}</td>
                    <td>
                      {c.statutory && <div>Statutory</div>}
                      {c.limits.map((l) => <div key={l.limitName}>{l.limitName}: {formatDollars(l.minAmount)}</div>)}
                      {umbrellaCountsFor(c) && c.limits.length > 0 && (
                        <div className="muted">An umbrella / excess policy can make up the difference</div>
                      )}
                    </td>
                    <td>{SCOPE_LABEL[c.source.scopeType]}</td>
                  </tr>
                ))}
                {e.endorsements.map((x) => (
                  <tr key={`${x.coverageType}-${x.endorsementType}`}>
                    <td>{x.endorsementType} endorsement</td>
                    <td>On {x.coverageType}{x.wording ? ` · ${x.wording}` : ""}</td>
                    <td>{SCOPE_LABEL[x.source.scopeType]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {e.certificateHolder && <p className="muted">Certificate holder: {e.certificateHolder.value}</p>}
        </section>
      ))}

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
