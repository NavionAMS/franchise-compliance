import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { franchisors, requirementSets } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can, canAccessFranchisor } from "@/lib/permissions";
import { ensureFranchiseSet } from "@/lib/requirements-db";
import { SCOPE_PRECEDENCE } from "@/lib/requirements";
import { scopeLabels } from "@/lib/scope-labels";
import { addBrand, addCoverageLine, addSizeTier, createSpecificSet, deleteSpecificSet, removeCoverageLine } from "@/lib/requirement-actions";
import { coverageLines } from "@/db/schema";
import { asc } from "drizzle-orm";
import { ActionForm } from "@/components/ActionForm";

// A franchisor's requirements: the franchise-wide set, specific rule sets,
// and the brands and franchisee sizes those rules can target.
export default async function RequirementsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser("requirements.view");
  if (user.role === "FRANCHISEE" || !canAccessFranchisor(user, id)) notFound();
  const franchisor = await db.query.franchisors.findFirst({ where: eq(franchisors.id, id) });
  if (!franchisor) notFound();

  await ensureFranchiseSet(id);
  const sets = await db.query.requirementSets.findMany({
    where: eq(requirementSets.franchisorId, id),
    with: { coverages: true, endorsements: true },
  });
  sets.sort((a, b) => SCOPE_PRECEDENCE.indexOf(b.scopeType) - SCOPE_PRECEDENCE.indexOf(a.scopeType));
  const names = await scopeLabels(id);
  const lines = await db.select().from(coverageLines).where(eq(coverageLines.franchisorId, id)).orderBy(asc(coverageLines.name));
  const edit = can(user, "requirements.edit");
  const base = `/franchisors/${id}/requirements`;

  return (
    <>
      <div className="crumbs">
        <Link href={`/franchisors/${id}`}>{franchisor.name}</Link> /
      </div>
      <h1>Insurance requirements</h1>
      <p className="muted">
        The franchise-wide set applies to every franchisee. A specific rule set for a brand, franchisee size or
        location replaces the franchise-wide rule for each coverage or endorsement it lists. If several specific sets
        list the same item, the most specific wins: location, then brand, then franchisee size.
      </p>
      {!edit && <p className="muted">View only. The franchisor maintains these requirements.</p>}

      <h2>Rule sets</h2>
      <table>
        <thead>
          <tr><th>Applies to</th><th>Coverages</th><th>Endorsements</th>{edit && <th />}</tr>
        </thead>
        <tbody>
          {sets.map((s) => (
            <tr key={s.id}>
              <td>
                <Link href={`${base}/${s.id}`}>{names.label(s.scopeType, s.scopeId)}</Link>
                {s.scopeType === "FRANCHISE" && s.fddName && <div className="muted">{s.fddName}</div>}
              </td>
              <td>{s.coverages.length}</td>
              <td>{s.endorsements.length}</td>
              {edit && (
                <td>
                  {s.scopeType !== "FRANCHISE" && (
                    <ActionForm action={deleteSpecificSet} submitLabel="Delete" inline variant="danger">
                      <input type="hidden" name="setId" value={s.id} />
                    </ActionForm>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {edit && (
        <>
          <h3>Add a specific rule set</h3>
          <ActionForm action={createSpecificSet} submitLabel="Create rule set">
            <input type="hidden" name="franchisorId" value={id} />
            <label htmlFor="target">Applies to</label>
            <select id="target" name="target" required defaultValue="">
              <option value="" disabled>Choose…</option>
              <optgroup label="Brand">
                {names.brands.map((b) => <option key={b.id} value={`BRAND:${b.id}`}>{b.name}</option>)}
              </optgroup>
              <optgroup label="Franchisee size">
                {names.sizeTiers.map((t) => <option key={t.id} value={`SIZE_TIER:${t.id}`}>{t.name}</option>)}
              </optgroup>
              <optgroup label="Location">
                {names.locations.map((l) => <option key={l.id} value={`LOCATION:${l.id}`}>{l.label}</option>)}
              </optgroup>
            </select>
          </ActionForm>
        </>
      )}

      <h2>Coverage lines</h2>
      <p className="muted">
        The standard list covers general, auto, workers comp, employers, umbrella/excess, property, professional, cyber,
        employment practices, liquor, crime, garage keepers and pollution liability. Add any other line you require here;
        it then appears in every rule set. List other names it may be printed under on certificates so it&apos;s recognized.
      </p>
      <table>
        <thead>
          <tr><th>Coverage line</th><th>Also printed as</th>{edit && <th />}</tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <td>{l.name}</td>
              <td>{l.aliases.join(", ") || "—"}</td>
              {edit && (
                <td>
                  <ActionForm action={removeCoverageLine} submitLabel="Remove" inline variant="danger">
                    <input type="hidden" name="id" value={l.id} />
                  </ActionForm>
                </td>
              )}
            </tr>
          ))}
          {lines.length === 0 && <tr><td colSpan={3} className="muted">Only the standard list so far.</td></tr>}
        </tbody>
      </table>
      {edit && (
        <ActionForm action={addCoverageLine} submitLabel="Add coverage line">
          <input type="hidden" name="franchisorId" value={id} />
          <label htmlFor="lineName">Coverage name (e.g. Food Contamination)</label>
          <input id="lineName" name="name" required />
          <label htmlFor="lineAliases">Other names on certificates, separated by commas (optional)</label>
          <input id="lineAliases" name="aliases" placeholder="e.g. Spoilage, Food Spoilage" />
        </ActionForm>
      )}

      <div className="grid2">
        <section>
          <h2>Brands</h2>
          <p className="muted">Assign a brand to each location on the franchisee&apos;s page.</p>
          <ul>{names.brands.map((b) => <li key={b.id}>{b.name}</li>)}</ul>
          {names.brands.length === 0 && <p className="muted">None yet.</p>}
          {edit && (
            <ActionForm action={addBrand} submitLabel="Add brand">
              <input type="hidden" name="franchisorId" value={id} />
              <label htmlFor="brandName">Brand name</label>
              <input id="brandName" name="name" required />
            </ActionForm>
          )}
        </section>
        <section>
          <h2>Franchisee sizes</h2>
          <p className="muted">Assign a size to each franchisee on its page.</p>
          <ul>{names.sizeTiers.map((t) => <li key={t.id}>{t.name}</li>)}</ul>
          {names.sizeTiers.length === 0 && <p className="muted">None yet.</p>}
          {edit && (
            <ActionForm action={addSizeTier} submitLabel="Add size">
              <input type="hidden" name="franchisorId" value={id} />
              <label htmlFor="tierName">Size name (e.g. Single unit, Multi-unit)</label>
              <input id="tierName" name="name" required />
            </ActionForm>
          )}
        </section>
      </div>
    </>
  );
}
