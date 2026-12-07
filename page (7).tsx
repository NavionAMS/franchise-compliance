import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { franchisees, submissions } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canAccessFranchisor } from "@/lib/permissions";
import { acceptReadings, requestReupload } from "@/lib/upload-actions";
import { confidenceThreshold, flattenCertificate, flattenEndorsement } from "@/lib/reading/fields";
import type { StoredExtraction } from "@/lib/reading/types";
import { ActionForm } from "@/components/ActionForm";
import { STATUS_CLASS, STATUS_LABEL } from "@/components/Submissions";

// Review one upload. Every reading is shown; uncertain ones are highlighted
// and each must be ticked to accept. Values can't be changed: if something
// is wrong, ask the franchisee for a clearer or correct copy.
export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser("certificate.review");
  const sub = await db.query.submissions.findFirst({ where: eq(submissions.id, id), with: { documents: true } });
  if (!sub || !canAccessFranchisor(user, sub.franchisorId)) notFound();
  const franchisee = await db.query.franchisees.findFirst({ where: eq(franchisees.id, sub.franchiseeId) });
  const docs = sub.documents.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "CERTIFICATE" ? -1 : 1));
  const t = confidenceThreshold();
  const open = sub.status === "NEEDS_REVIEW";

  const docViews = docs.map((d) => {
    const x = d.extraction as StoredExtraction | null;
    const fields = x?.ok ? (x.kind === "CERTIFICATE" ? flattenCertificate(x.data, t) : flattenEndorsement(x.data, t)) : null;
    return { d, x, fields };
  });
  const canAccept = open && !sub.readError && docViews.every((v) => v.fields !== null);
  const readings = (
    <>
        {docViews.map(({ d, x, fields }) => (
          <div key={d.id} className="review-doc">
            <h2>
              {d.kind === "CERTIFICATE" ? "Certificate" : "Endorsement"}:{" "}
              <a href={`/files/${d.id}`} target="_blank" rel="noopener">{d.fileName}</a>
            </h2>
            {!x && <p className="muted">Not read yet.</p>}
            {x && !x.ok && <p className="error">{x.error}</p>}
            {fields && (
              <table>
                <thead>
                  <tr><th>Field</th><th>Reading</th><th>Confidence</th><th>Accept</th></tr>
                </thead>
                <tbody>
                  {fields.map((f) => (
                    <tr key={f.key} className={f.uncertain ? "uncertain" : undefined}>
                      <td>{f.label}</td>
                      <td>{f.display}</td>
                      <td>
                        {Math.round(f.confidence * 100)}%
                        {f.reason === "missing" && <span className="muted"> · not found</span>}
                      </td>
                      <td>
                        {f.uncertain && canAccept && (
                          <input
                            type="checkbox"
                            name="accept"
                            value={`${d.id}:${f.key}`}
                            aria-label={`Accept ${f.label}`}
                            style={{ width: "auto" }}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
    </>
  );
  const uncertainTotal = docViews.reduce((n, v) => n + (v.fields?.filter((f) => f.uncertain).length ?? 0), 0);

  return (
    <>
      <div className="crumbs"><Link href="/review">Review queue</Link> /</div>
      <h1>{franchisee?.legalName}: upload from {sub.createdAt.toLocaleDateString("en-US")}</h1>
      <p><span className={STATUS_CLASS[sub.status]}>{STATUS_LABEL[sub.status]}</span></p>
      {sub.readError && <p className="error">Couldn&apos;t read: {sub.readError}</p>}

      {canAccept ? (
        <ActionForm action={acceptReadings} submitLabel={`Accept ${uncertainTotal} uncertain reading${uncertainTotal === 1 ? "" : "s"}`}>
          <input type="hidden" name="submissionId" value={sub.id} />
          {readings}
        </ActionForm>
      ) : (
        readings
      )}
      {!open && <p className="muted">This upload has already been reviewed.</p>}

      {open && (
        <>
          <h2>Or ask for a new upload</h2>
          <ActionForm action={requestReupload} submitLabel="Request new upload" variant="primary">
            <input type="hidden" name="submissionId" value={sub.id} />
            <label htmlFor="reason">What&apos;s wrong? (the franchisee sees this)</label>
            <textarea id="reason" name="reason" required placeholder="e.g. The scan is blurry; please upload the PDF from your agent." />
          </ActionForm>
        </>
      )}
    </>
  );
}
