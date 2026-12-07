import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { requirementSets } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can, canAccessFranchisor } from "@/lib/permissions";
import { scopeLabels } from "@/lib/scope-labels";
import { ENDORSEMENT_TYPES, LIMIT_SUGGESTIONS, formatDollars } from "@/lib/coverage";
import { coverageChoices } from "@/lib/requirements-db";
import { umbrellaCountsFor } from "@/lib/requirements";
import { addCoverage, addEndorsement, removeCoverage, removeEndorsement, saveSetDetails } from "@/lib/requirement-actions";
import { ActionForm } from "@/components/ActionForm";

const LIMIT_ROWS = 6;
const ALL_LIMIT_NAMES = [...new Set(Object.values(LIMIT_SUGGESTIONS).flat())];

// Edit one requirement set: its details, required coverages with minimum
// limits, and required endorsements.
export default async function RequirementSetPage({ params }: { params: Promise<{ id: string; setId: string }> }) {
  const { id, setId } = await params;
  const user = await requireUser("requirements.view");
  if (user.role === "FRANCHISEE" || !canAccessFranchisor(user, id)) notFound();

  const set = await db.query.requirementSets.findFirst({
    where: eq(requirementSets.id, setId),
    with: { coverages: { with: { limits: true } }, endorsements: true },
  });
  if (!set || set.franchisorId !== id) notFound();
  set.coverages.sort((a, b) => a.coverageType.localeCompare(b.coverageType));
  set.endorsements.sort((a, b) => a.coverageType.localeCompare(b.coverageType));

  const names = await scopeLabels(id);
  const choices = await coverageChoices(id);
  const edit = can(user, "requirements.edit");
  const isFranchise = set.scopeType === "FRANCHISE";

  return (
    <>
      <div className="crumbs">
        <Link href={`/franchisors/${id}`}>Franchise</Link> / <Link href={`/franchisors/${id}/requirements`}>Requirements</Link> /
      </div>
      <h1>{isFranchise ? "Franchise-wide requirements" : names.label(set.scopeType, set.scopeId)}</h1>
      <p className="muted">
        {isFranchise
          ? "These apply to every franchisee unless a specific rule set replaces them."
          : "Each coverage or endorsement listed here replaces the franchise-wide rule for the same item. Anything not listed still follows the franchise-wide set."}
      </p>

      <h2>Details</h2>
      {edit ? (
        <ActionForm action={saveSetDetails} submitLabel="Save details">
          <input type="hidden" name="setId" value={set.id} />
          {isFranchise && (
            <>
              <label htmlFor="fddName">FDD source (e.g. 2026 FDD, Item 8)</label>
              <input id="fddName" name="fddName" defaultValue={set.fddName ?? ""} />
              <label htmlFor="fddDate">FDD version date</label>
              <input id="fddDate" name="fddDate" type="date" defaultValue={set.fddDate ?? ""} />
            </>
          )}
          <label htmlFor="certificateHolder">Required certificate holder{isFranchise ? "" : " (leave blank to use franchise-wide)"}</label>
          <input id="certificateHolder" name="certificateHolder" defaultValue={set.certificateHolder ?? ""} />
          <label htmlFor="notes">Notes</label>
          <input id="notes" name="notes" defaultValue={set.notes ?? ""} />
        </ActionForm>
      ) : (
        <table>
          <tbody>
            {isFranchise && <tr><th>FDD source</th><td>{set.fddName ?? "—"} {set.fddDate ? `(${set.fddDate})` : ""}</td></tr>}
            <tr><th>Certificate holder</th><td>{set.certificateHolder ?? "—"}</td></tr>
            <tr><th>Notes</th><td>{set.notes ?? "—"}</td></tr>
          </tbody>
        </table>
      )}

      <h2>Coverages</h2>
      <table>
        <thead>
          <tr><th>Coverage</th><th>Minimum limits</th>{edit && <th />}</tr>
        </thead>
        <tbody>
          {set.coverages.map((c) => (
            <tr key={c.id}>
              <td>{c.coverageType}</td>
              <td>
                {!c.required ? (
                  <span className="badge off">Not required here</span>
                ) : (
                  <>
                    {c.statutory && <div>Statutory</div>}
                    {c.limits.map((l) => (
                      <div key={l.id}>{l.limitName}: {formatDollars(l.minAmount)}</div>
                    ))}
                    {umbrellaCountsFor(c) && <div className="muted">Umbrella / excess counts toward these limits</div>}
                  </>
                )}
              </td>
              {edit && (
                <td>
                  <ActionForm action={removeCoverage} submitLabel="Remove" inline variant="danger">
                    <input type="hidden" name="id" value={c.id} />
                  </ActionForm>
                </td>
              )}
            </tr>
          ))}
          {set.coverages.length === 0 && <tr><td colSpan={3} className="muted">No coverages yet.</td></tr>}
        </tbody>
      </table>

      {edit && (
        <>
          <h3>Add a coverage</h3>
          <ActionForm action={addCoverage} submitLabel="Add coverage">
            <input type="hidden" name="setId" value={set.id} />
            <label htmlFor="coverageType">Coverage</label>
            <select id="coverageType" name="coverageType" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {choices.map((t) => <option key={t}>{t}</option>)}
            </select>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              Need a line that isn&apos;t listed? Add it under Coverage lines on the{" "}
              <Link href={`/franchisors/${id}/requirements`}>requirements page</Link>.
            </p>
            {isFranchise ? (
              <input type="hidden" name="mode" value="required" />
            ) : (
              <>
                <label htmlFor="mode">Rule</label>
                <select id="mode" name="mode" defaultValue="required">
                  <option value="required">Required, with the limits below</option>
                  <option value="not_required">Not required here</option>
                </select>
              </>
            )}
            <label style={{ fontWeight: 400 }}>
              <input type="checkbox" name="statutory" style={{ width: "auto", marginRight: 6 }} />
              Statutory limits (e.g. workers compensation)
            </label>
            <label style={{ fontWeight: 400 }}>
              <input type="checkbox" name="umbrellaCounts" style={{ width: "auto", marginRight: 6 }} />
              Automobile Liability only: an umbrella / excess policy may count toward these limits
            </label>
            <p className="muted" style={{ margin: "4px 0 0" }}>General Liability always counts an umbrella / excess policy toward its limits.</p>
            <datalist id="limit-names">{ALL_LIMIT_NAMES.map((n) => <option key={n} value={n} />)}</datalist>
            <label>Minimum limits (amounts like 1,000,000 or 1M)</label>
            {Array.from({ length: LIMIT_ROWS }, (_, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 8, marginBottom: 6 }}>
                <input name={`limitName${i}`} list="limit-names" placeholder="Limit name, e.g. Each occurrence" aria-label={`Limit ${i + 1} name`} />
                <input name={`amount${i}`} placeholder="Amount" aria-label={`Limit ${i + 1} amount`} />
              </div>
            ))}
          </ActionForm>
        </>
      )}

      <h2>Endorsements</h2>
      <table>
        <thead>
          <tr><th>Coverage</th><th>Endorsement</th><th>Wording / named party</th>{edit && <th />}</tr>
        </thead>
        <tbody>
          {set.endorsements.map((e) => (
            <tr key={e.id}>
              <td>{e.coverageType}</td>
              <td>{e.endorsementType} {!e.required && <span className="badge off">Not required here</span>}</td>
              <td>{e.wording ?? "—"}</td>
              {edit && (
                <td>
                  <ActionForm action={removeEndorsement} submitLabel="Remove" inline variant="danger">
                    <input type="hidden" name="id" value={e.id} />
                  </ActionForm>
                </td>
              )}
            </tr>
          ))}
          {set.endorsements.length === 0 && <tr><td colSpan={4} className="muted">No endorsements yet.</td></tr>}
        </tbody>
      </table>

      {edit && (
        <>
          <h3>Add an endorsement</h3>
          <ActionForm action={addEndorsement} submitLabel="Add endorsement">
            <input type="hidden" name="setId" value={set.id} />
            <label htmlFor="endorsementType">Endorsement</label>
            <select id="endorsementType" name="endorsementType" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {ENDORSEMENT_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
            <label htmlFor="eCoverage">On coverage</label>
            <select id="eCoverage" name="coverageType" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {choices.map((t) => <option key={t}>{t}</option>)}
            </select>
            <label htmlFor="wording">Wording or named party (e.g. who must be additional insured)</label>
            <input id="wording" name="wording" />
            {isFranchise ? (
              <input type="hidden" name="mode" value="required" />
            ) : (
              <>
                <label htmlFor="eMode">Rule</label>
                <select id="eMode" name="mode" defaultValue="required">
                  <option value="required">Required</option>
                  <option value="not_required">Not required here</option>
                </select>
              </>
            )}
          </ActionForm>
        </>
      )}
    </>
  );
}
