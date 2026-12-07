import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { submissions } from "@/db/schema";
import { db } from "@/lib/db";
import { uploadSubmission } from "@/lib/upload-actions";
import { ActionForm } from "./ActionForm";

export const STATUS_LABEL = {
  READING: "Reading…",
  NEEDS_REVIEW: "Waiting for franchisor review",
  READY: "Accepted",
  REUPLOAD_REQUESTED: "New upload requested",
} as const;

export const STATUS_CLASS = {
  READING: "badge",
  NEEDS_REVIEW: "badge warn",
  READY: "badge good",
  REUPLOAD_REQUESTED: "badge off",
} as const;

// A franchisee's uploads (newest first), plus the upload form for the
// franchisee's own users.
export async function Submissions({
  franchiseeId,
  canUpload,
  canReview,
  locations,
}: {
  franchiseeId: string;
  canUpload: boolean;
  canReview: boolean;
  locations: { id: string; label: string }[];
}) {
  const rows = await db.query.submissions.findMany({
    where: eq(submissions.franchiseeId, franchiseeId),
    with: { documents: true, locations: true },
    orderBy: [desc(submissions.createdAt)],
    limit: 20,
  });
  const latestAsk = rows.find((r) => r.status === "REUPLOAD_REQUESTED");
  const newestIsAsk = rows[0]?.status === "REUPLOAD_REQUESTED";
  const label = new Map(locations.map((l) => [l.id, l.label]));

  return (
    <section>
      <h2>Certificates</h2>
      {canUpload && newestIsAsk && latestAsk && (
        <p className="error">
          Your franchisor asked for a new upload: &ldquo;{latestAsk.reuploadReason}&rdquo;
        </p>
      )}
      <table>
        <thead>
          <tr><th>Uploaded</th><th>Documents</th><th>Locations</th><th>Status</th></tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td>{s.createdAt.toLocaleString("en-US")}</td>
              <td>
                {s.documents
                  .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "CERTIFICATE" ? -1 : 1))
                  .map((d) => (
                    <div key={d.id}>
                      <a href={`/files/${d.id}`} target="_blank" rel="noopener">{d.fileName}</a>{" "}
                      <span className="muted">({d.kind === "CERTIFICATE" ? "certificate" : "endorsement"})</span>
                    </div>
                  ))}
              </td>
              <td className="muted">
                {s.locations.length === 0 ? "—" : s.locations.map((l) => <div key={l.locationId}>{label.get(l.locationId) ?? "—"}</div>)}
              </td>
              <td>
                <span className={STATUS_CLASS[s.status]}>{STATUS_LABEL[s.status]}</span>
                {s.status === "REUPLOAD_REQUESTED" && s.reuploadReason && <div className="muted">&ldquo;{s.reuploadReason}&rdquo;</div>}
                {s.status === "NEEDS_REVIEW" && canReview && <div><Link href={`/review/${s.id}`}>Review</Link></div>}
              </td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">No certificates uploaded yet.</td></tr>}
        </tbody>
      </table>

      {canUpload && (
        <>
          <h3>Upload a certificate</h3>
          <p className="muted">
            Upload the certificate and endorsements exactly as your insurance agent or carrier sent them (PDF, PNG or JPEG, up to 10 MB each).
          </p>
          <ActionForm action={uploadSubmission} submitLabel="Upload">
            <label htmlFor="certificate">Certificate of insurance</label>
            <input id="certificate" name="certificate" type="file" accept="application/pdf,image/png,image/jpeg" required />
            <label htmlFor="endorsements">Endorsements (optional, choose several)</label>
            <input id="endorsements" name="endorsements" type="file" accept="application/pdf,image/png,image/jpeg" multiple />
            {locations.length > 0 && (
              <fieldset style={{ border: 0, padding: 0, margin: "14px 0 0" }}>
                <legend style={{ fontWeight: 600 }}>Locations this certificate covers</legend>
                {locations.map((l) => (
                  <label key={l.id} style={{ fontWeight: 400, margin: "4px 0" }}>
                    <input type="checkbox" name="locationIds" value={l.id} defaultChecked style={{ width: "auto", marginRight: 6 }} />
                    {l.label}
                  </label>
                ))}
              </fieldset>
            )}
          </ActionForm>
        </>
      )}
    </section>
  );
}
