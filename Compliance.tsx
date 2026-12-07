import { and, asc, eq, ne } from "drizzle-orm";
import { deficiencies, locations } from "@/db/schema";
import { db } from "@/lib/db";
import { can, type SessionUser } from "@/lib/permissions";
import {
  approveDeficiency,
  dismissDeficiency,
  editDeficiency,
  recheckNow,
  reopenDeficiency,
} from "@/lib/compliance-actions";
import { ActionForm } from "./ActionForm";

const DEF_STATUS = {
  OPEN: { label: "Open", cls: "badge warn" },
  APPROVED: { label: "Confirmed by franchisor", cls: "badge off" },
  DISMISSED: { label: "Dismissed", cls: "badge" },
  RESOLVED: { label: "Resolved", cls: "badge good" },
} as const;

// Compliance status and deficiency list for each location of a franchisee.
// The franchisee sees open and confirmed deficiencies (in the franchisor's
// wording when edited). The franchisor also sees dismissed ones and can
// approve, edit, dismiss or reopen each.
export async function Compliance({
  viewer,
  franchiseeId,
  labels,
  hasRequirements,
}: {
  viewer: SessionUser;
  franchiseeId: string;
  labels: Map<string, string>;
  hasRequirements: Map<string, boolean>;
}) {
  const isFranchisee = viewer.role === "FRANCHISEE";
  const decide = can(viewer, "deficiency.decide");
  const rows = await db
    .select()
    .from(deficiencies)
    .where(and(eq(deficiencies.franchiseeId, franchiseeId), ne(deficiencies.status, "RESOLVED")))
    .orderBy(asc(deficiencies.detectedAt));
  const locs = await db
    .select({ id: locations.id, checkedAt: locations.complianceCheckedAt })
    .from(locations)
    .where(eq(locations.franchiseeId, franchiseeId));

  return (
    <section>
      <h2>Compliance</h2>
      {locs.length === 0 && <p className="muted">Add a location to check compliance.</p>}
      {locs.map((loc) => {
        const all = rows.filter((r) => r.locationId === loc.id);
        const active = all.filter((r) => r.status === "OPEN" || r.status === "APPROVED");
        const shown = isFranchisee ? active : all;
        const status = !hasRequirements.get(loc.id)
          ? { text: "No requirements set", cls: "badge" }
          : !loc.checkedAt
            ? { text: "Not checked yet", cls: "badge" }
            : active.length === 0
              ? { text: "Compliant", cls: "badge good" }
              : { text: `Not compliant: ${active.length} deficienc${active.length === 1 ? "y" : "ies"}`, cls: "badge off" };
        return (
          <div key={loc.id} style={{ marginBottom: 24 }}>
            <h3>
              {labels.get(loc.id)} <span className={status.cls}>{status.text}</span>
            </h3>
            {loc.checkedAt && <p className="muted">Last checked {loc.checkedAt.toLocaleString("en-US")}</p>}
            {shown.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th>Deficiency</th>
                    <th>Required</th>
                    <th>Found</th>
                    <th>Status</th>
                    {decide && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((d) => (
                    <tr key={d.id}>
                      <td>
                        {d.franchisorMessage ?? d.message}
                        {!isFranchisee && d.franchisorMessage && <div className="muted">System wording: {d.message}</div>}
                        {!isFranchisee && d.status === "DISMISSED" && d.dismissReason && (
                          <div className="muted">Dismissed: {d.dismissReason}</div>
                        )}
                      </td>
                      <td>{d.required}</td>
                      <td>{d.found}</td>
                      <td><span className={DEF_STATUS[d.status].cls}>{DEF_STATUS[d.status].label}</span></td>
                      {decide && (
                        <td style={{ minWidth: 190 }}>
                          {d.status === "DISMISSED" ? (
                            <ActionForm action={reopenDeficiency} submitLabel="Reopen" inline variant="link">
                              <input type="hidden" name="deficiencyId" value={d.id} />
                            </ActionForm>
                          ) : (
                            <>
                              {d.status === "OPEN" && (
                                <ActionForm action={approveDeficiency} submitLabel="Approve" inline variant="link">
                                  <input type="hidden" name="deficiencyId" value={d.id} />
                                </ActionForm>
                              )}
                              <details>
                                <summary>Edit wording</summary>
                                <ActionForm action={editDeficiency} submitLabel="Save and approve">
                                  <input type="hidden" name="deficiencyId" value={d.id} />
                                  <textarea name="message" defaultValue={d.franchisorMessage ?? d.message} aria-label="Wording the franchisee sees" />
                                </ActionForm>
                              </details>
                              <details>
                                <summary>Dismiss</summary>
                                <ActionForm action={dismissDeficiency} submitLabel="Dismiss">
                                  <input type="hidden" name="deficiencyId" value={d.id} />
                                  <textarea name="reason" required placeholder="Why doesn't this apply?" aria-label="Reason for dismissing" />
                                </ActionForm>
                              </details>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
      {can(viewer, "franchisee.classify") && locs.length > 0 && (
        <ActionForm action={recheckNow} submitLabel="Re-check now" inline variant="link">
          <input type="hidden" name="franchiseeId" value={franchiseeId} />
        </ActionForm>
      )}
    </section>
  );
}
