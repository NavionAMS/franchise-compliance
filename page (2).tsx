import { desc, eq } from "drizzle-orm";
import { emails } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";

const KIND_LABEL: Record<string, string> = {
  upload_result: "Certificate uploaded",
  review_needed: "Review needed",
  reupload_request: "Re-upload request",
  deficiencies_found: "Deficiency list",
  deficiency_list_updated: "Updated deficiency list",
  specific_rule_applied: "Specific rule applied",
  expiration_reminder: "Expiration reminder",
  lapse_notice: "Lapse notice",
  monthly_expirations: "Monthly expiration list",
};

// Every automatic email: brokerage admins see all, a franchisor sees those
// about its own franchise.
export default async function EmailsPage() {
  const user = await requireUser("audit.view");
  const rows = await db
    .select()
    .from(emails)
    .where(user.role === "BROKERAGE_ADMIN" ? undefined : eq(emails.franchisorId, user.franchisorId!))
    .orderBy(desc(emails.createdAt))
    .limit(200);

  return (
    <>
      <h1>Emails</h1>
      <p className="muted">The most recent 200 automatic emails. Click a subject to read it.</p>
      <table>
        <thead>
          <tr><th>Created</th><th>Type</th><th>To</th><th>Subject</th><th>Status</th></tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id}>
              <td>{e.createdAt.toLocaleString("en-US")}</td>
              <td>{KIND_LABEL[e.kind] ?? e.kind}</td>
              <td>{e.toAddress}</td>
              <td>
                <details>
                  <summary>{e.subject}</summary>
                  <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 13 }}>{e.text}</pre>
                </details>
              </td>
              <td>
                {e.status === "SENT" && <span className="badge good">Sent {e.sentAt?.toLocaleString("en-US")}</span>}
                {e.status === "PENDING" && <span className="badge">Waiting until {e.sendAfter.toLocaleTimeString("en-US")}</span>}
                {e.status === "FAILED" && <span className="badge off" title={e.lastError ?? ""}>Failed</span>}
              </td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={5} className="muted">No emails yet.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
