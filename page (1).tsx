import Link from "next/link";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { auditLog, deficiencies, franchisees, franchisors, submissions, users } from "@/db/schema";
import { db } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { franchisorSummary } from "@/lib/dashboard";
import { STATUS_INFO } from "@/lib/status";
import { FranchisorDashboard } from "@/components/FranchisorDashboard";

type Search = { denied?: string; status?: string; q?: string };

// One dashboard page, three views: franchisor, brokerage admin, franchisee.
export default async function Dashboard({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser("compliance.view");
  const sp = await searchParams;
  return (
    <>
      {sp.denied && <p className="error">You don&apos;t have access to that page.</p>}
      {user.role === "FRANCHISOR" && <FranchisorView user={user} sp={sp} />}
      {user.role === "BROKERAGE_ADMIN" && <AdminView user={user} />}
      {user.role === "FRANCHISEE" && <FranchiseeView user={user} />}
    </>
  );
}

async function FranchisorView({ user, sp }: { user: CurrentUser; sp: Search }) {
  const s = await franchisorSummary(user.franchisorId!);
  if (!s) return null;
  return (
    <>
      <h1>{s.name}: compliance dashboard</h1>
      <FranchisorDashboard s={s} basePath="/dashboard" filter={sp.status} q={sp.q} showReviewLink />
    </>
  );
}

// Brokerage overview: every franchisor at a glance, plus recent activity.
async function AdminView({ user }: { user: CurrentUser }) {
  const list = await db.select().from(franchisors).where(eq(franchisors.active, true)).orderBy(asc(franchisors.name));
  const summaries = (await Promise.all(list.map((f) => franchisorSummary(f.id)))).filter((s) => s !== null);
  const totals = summaries.reduce(
    (t, s) => ({
      franchisees: t.franchisees + s.rows.length,
      compliant: t.compliant + s.counts.COMPLIANT,
      attention: t.attention + s.counts.NOT_COMPLIANT + s.counts.NO_CERTIFICATE,
      lapsed: t.lapsed + s.lapsed.length,
    }),
    { franchisees: 0, compliant: 0, attention: 0, lapsed: 0 },
  );
  const audit = await db
    .select({ id: auditLog.id, at: auditLog.at, action: auditLog.action, actorName: users.name, franchisor: franchisors.name })
    .from(auditLog)
    .leftJoin(users, eq(auditLog.actorId, users.id))
    .leftJoin(franchisors, eq(auditLog.franchisorId, franchisors.id))
    .orderBy(desc(auditLog.at))
    .limit(15);

  return (
    <>
      <h1>Brokerage overview</h1>
      <div className="tiles">
        <div className="tile"><div className="tile-n">{summaries.length}</div><div className="tile-label">Active franchisors</div></div>
        <div className="tile"><div className="tile-n">{totals.franchisees}</div><div className="tile-label">Active franchisees</div></div>
        <div className="tile">
          <div className="tile-n">{totals.compliant}</div>
          <div className="tile-label">Compliant</div>
          {totals.franchisees > 0 && <div className="muted tile-sub">{Math.round((totals.compliant / totals.franchisees) * 100)}% of franchisees</div>}
        </div>
        <div className={`tile${totals.attention ? " tile-alert" : ""}`}><div className="tile-n">{totals.attention}</div><div className="tile-label">{totals.attention > 0 && <span aria-hidden="true">● </span>}Need attention</div></div>
        <div className={`tile${totals.lapsed ? " tile-alert" : ""}`}><div className="tile-n">{totals.lapsed}</div><div className="tile-label">{totals.lapsed > 0 && <span aria-hidden="true">● </span>}Lapsed policies</div></div>
      </div>

      <h2>Franchisors</h2>
      <table>
        <thead>
          <tr>
            <th>Franchisor</th>
            <th>Franchisees</th>
            <th>Compliant</th>
            <th>Need attention</th>
            <th>Set-up incomplete</th>
            <th>Waiting for review</th>
            <th>Expiring in 30 days</th>
            <th>Lapsed</th>
          </tr>
        </thead>
        <tbody>
          {summaries.map((s) => {
            const n = s.rows.length;
            const setup = s.counts.NOT_CHECKED + s.counts.NO_REQUIREMENTS + s.counts.NO_LOCATIONS;
            return (
              <tr key={s.franchisorId}>
                <td><Link href={`/franchisors/${s.franchisorId}/dashboard`}>{s.name}</Link></td>
                <td>{n}</td>
                <td>{s.counts.COMPLIANT}{n > 0 && <span className="muted"> ({Math.round((s.counts.COMPLIANT / n) * 100)}%)</span>}</td>
                <td>{s.counts.NOT_COMPLIANT + s.counts.NO_CERTIFICATE || "—"}</td>
                <td>{setup || "—"}</td>
                <td>{s.waitingReview || "—"}</td>
                <td>{s.expirations.filter((e) => e.daysLeft <= 30).length || "—"}</td>
                <td>{s.lapsed.length || "—"}</td>
              </tr>
            );
          })}
          {summaries.length === 0 && <tr><td colSpan={8} className="muted">No franchisors yet. <Link href="/franchisors">Add one</Link>.</td></tr>}
        </tbody>
      </table>

      <h2>Recent activity</h2>
      <table>
        <thead>
          <tr><th>When</th><th>Who</th><th>Franchisor</th><th>Action</th></tr>
        </thead>
        <tbody>
          {audit.map((a) => (
            <tr key={a.id}>
              <td>{a.at.toLocaleString("en-US")}</td>
              <td>{a.actorName ?? "System"}</td>
              <td>{a.franchisor ?? "—"}</td>
              <td>{a.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">Signed in as {user.email}.</p>
    </>
  );
}

// Franchisee's own status: what's wrong, what's expiring, what to do next.
async function FranchiseeView({ user }: { user: CurrentUser }) {
  const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, user.franchiseeId!) });
  if (!f) return null;
  const s = await franchisorSummary(f.franchisorId);
  const row = s?.rows.find((r) => r.id === f.id);
  const exps = (s?.expirations ?? []).filter((e) => e.franchiseeId === f.id);
  const lapsed = (s?.lapsed ?? []).filter((e) => e.franchiseeId === f.id);
  const open = await db
    .select({ text: deficiencies.message, edited: deficiencies.franchisorMessage })
    .from(deficiencies)
    .where(and(eq(deficiencies.franchiseeId, f.id), inArray(deficiencies.status, ["OPEN", "APPROVED"])));
  const latest = await db.query.submissions.findFirst({
    where: eq(submissions.franchiseeId, f.id),
    orderBy: [desc(submissions.createdAt)],
  });

  return (
    <>
      <h1>{f.legalName}</h1>
      <p className="muted">Insurance compliance for {s?.name}</p>
      {row && (
        <p>
          Overall status: <span className={STATUS_INFO[row.status].cls}>{STATUS_INFO[row.status].label}</span>
        </p>
      )}
      {latest?.status === "REUPLOAD_REQUESTED" && (
        <p className="error">Your franchisor asked for a new upload: &ldquo;{latest.reuploadReason}&rdquo;</p>
      )}
      {latest?.status === "NEEDS_REVIEW" && <p className="muted">Your latest upload is waiting for your franchisor&apos;s review.</p>}

      <h2>What needs attention</h2>
      {open.length === 0 && lapsed.length === 0 ? (
        <p>Nothing right now.</p>
      ) : (
        <ul>
          {lapsed.map((e, i) => (
            <li key={`l${i}`}>
              {e.coverage} (policy {e.policyNumber}) expired on {e.expires}. Upload the renewal.
            </li>
          ))}
          {open.map((d, i) => <li key={i}>{d.edited ?? d.text}</li>)}
        </ul>
      )}

      <h2>Coming up</h2>
      {exps.length === 0 ? (
        <p className="muted">No required policies expire in the next 90 days.</p>
      ) : (
        <ul>
          {exps.map((e, i) => (
            <li key={i}>
              {e.coverage} (policy {e.policyNumber}) expires {e.expires}, in {e.daysLeft} days.
            </li>
          ))}
        </ul>
      )}

      <p>
        <Link href={`/franchisees/${f.id}`}>Upload a certificate and see full details →</Link>
      </p>
    </>
  );
}
