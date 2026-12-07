import Link from "next/link";
import { after } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { franchisees, submissions } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { processStuckSubmissions } from "@/lib/reading/process";

// Franchisor's queue of uploads with uncertain or unreadable readings.
export default async function ReviewQueue() {
  const user = await requireUser("certificate.review");
  // Finish any reading interrupted by a server restart.
  after(() => processStuckSubmissions());
  const rows = await db
    .select({ id: submissions.id, createdAt: submissions.createdAt, readError: submissions.readError, franchisee: franchisees.legalName })
    .from(submissions)
    .innerJoin(franchisees, eq(submissions.franchiseeId, franchisees.id))
    .where(and(eq(submissions.franchisorId, user.franchisorId!), eq(submissions.status, "NEEDS_REVIEW")))
    .orderBy(asc(submissions.createdAt));

  return (
    <>
      <h1>Review queue</h1>
      <p className="muted">
        Uploads where the system wasn&apos;t sure about some readings, or couldn&apos;t read a document. For each one,
        accept the uncertain readings or ask the franchisee for a clearer or correct copy.
      </p>
      <table>
        <thead>
          <tr><th>Uploaded</th><th>Franchisee</th><th>Why</th><th /></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.createdAt.toLocaleString("en-US")}</td>
              <td>{r.franchisee}</td>
              <td>{r.readError ? "A document couldn't be read" : "Some readings are uncertain"}</td>
              <td><Link href={`/review/${r.id}`}>Review</Link></td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={4} className="muted">Nothing waiting for review.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
