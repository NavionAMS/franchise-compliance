import Link from "next/link";
import type { FranchisorSummary, Expiration } from "@/lib/dashboard";
import { STATUS_INFO, type Status } from "@/lib/status";

const FILTERS: { key: string; label: string; match: (s: Status) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "attention", label: "Needs attention", match: (s) => s === "NOT_COMPLIANT" || s === "NO_CERTIFICATE" },
  { key: "compliant", label: "Compliant", match: (s) => s === "COMPLIANT" },
  { key: "setup", label: "Set-up incomplete", match: (s) => s === "NOT_CHECKED" || s === "NO_REQUIREMENTS" || s === "NO_LOCATIONS" },
];

const when = (days: number) => (days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);

function ExpiryTable({ rows, empty, lapsed }: { rows: Expiration[]; empty: string; lapsed?: boolean }) {
  return (
    <table>
      <thead>
        <tr><th>Franchisee</th><th>Location</th><th>Coverage</th><th>Policy</th><th>{lapsed ? "Expired" : "Expires"}</th></tr>
      </thead>
      <tbody>
        {rows.map((e, i) => (
          <tr key={`${e.franchiseeId}-${e.location}-${e.coverage}-${i}`}>
            <td><Link href={`/franchisees/${e.franchiseeId}`}>{e.franchisee}</Link></td>
            <td>{e.location}</td>
            <td>{e.coverage}</td>
            <td>{e.policyNumber}</td>
            <td>
              {e.expires}{" "}
              <span className="muted">({lapsed ? `${-e.daysLeft} days ago` : when(e.daysLeft)})</span>
            </td>
          </tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={5} className="muted">{empty}</td></tr>}
      </tbody>
    </table>
  );
}

// The franchisor's view of its whole franchise: headline numbers, a
// filterable list of franchisees, and upcoming / lapsed expirations.
export function FranchisorDashboard({
  s,
  basePath,
  filter = "all",
  q = "",
  showReviewLink,
}: {
  s: FranchisorSummary;
  basePath: string;
  filter?: string;
  q?: string;
  showReviewLink: boolean;
}) {
  const f = FILTERS.find((x) => x.key === filter) ?? FILTERS[0];
  const needle = q.trim().toLowerCase();
  const rows = s.rows.filter((r) => f.match(r.status) && (!needle || r.name.toLowerCase().includes(needle)));
  const total = s.rows.length;
  const attention = s.counts.NOT_COMPLIANT + s.counts.NO_CERTIFICATE;
  const in30 = s.expirations.filter((e) => e.daysLeft <= 30).length;
  const href = (key: string) => `${basePath}?status=${key}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  const tiles = [
    { n: total, label: "Active franchisees", link: href("all") },
    { n: s.counts.COMPLIANT, label: "Compliant", link: href("compliant"), sub: total ? `${Math.round((s.counts.COMPLIANT / total) * 100)}% of franchisees` : undefined },
    { n: attention, label: "Need attention", link: href("attention"), sub: `${s.counts.NO_CERTIFICATE} with no certificate`, alert: attention > 0 },
    { n: s.waitingReview, label: "Uploads waiting for review", link: showReviewLink ? "/review" : undefined, alert: s.waitingReview > 0 },
    { n: in30, label: "Policies expiring in 30 days", link: "#expiring" },
    { n: s.lapsed.length, label: "Lapsed policies", link: "#lapsed", alert: s.lapsed.length > 0 },
  ];

  return (
    <>
      <div className="tiles">
        {tiles.map((t) => {
          const body = (
            <>
              <div className="tile-n">{t.n}</div>
              <div className="tile-label">{t.alert && <span aria-hidden="true">● </span>}{t.label}</div>
              {t.sub && <div className="muted tile-sub">{t.sub}</div>}
            </>
          );
          return t.link ? (
            <Link key={t.label} href={t.link} className={`tile${t.alert ? " tile-alert" : ""}`}>{body}</Link>
          ) : (
            <div key={t.label} className={`tile${t.alert ? " tile-alert" : ""}`}>{body}</div>
          );
        })}
      </div>

      <h2>Franchisees</h2>
      <div className="filters">
        {FILTERS.map((x) => (
          <Link key={x.key} href={href(x.key)} className={x.key === f.key ? "chip chip-on" : "chip"} aria-current={x.key === f.key ? "true" : undefined}>
            {x.label}
          </Link>
        ))}
        <form method="get" action={basePath} className="search">
          <input type="hidden" name="status" value={f.key} />
          <input name="q" defaultValue={q} placeholder="Search franchisees" aria-label="Search franchisees" />
        </form>
        <a href={`/franchisors/${s.franchisorId}/export`} className="chip">Download CSV</a>
      </div>
      <table>
        <thead>
          <tr>
            <th>Franchisee</th>
            <th>Status</th>
            <th>Locations</th>
            <th>Open deficiencies</th>
            <th>Next expiration</th>
            <th>Last upload</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><Link href={`/franchisees/${r.id}`}>{r.name}</Link></td>
              <td>
                <span className={STATUS_INFO[r.status].cls}>{STATUS_INFO[r.status].label}</span>
                {r.waitingReview > 0 && (
                  <div>{showReviewLink ? <Link href="/review">Upload waiting for review</Link> : <span className="muted">Upload waiting for review</span>}</div>
                )}
              </td>
              <td>{r.locations}</td>
              <td>{r.activeDeficiencies || "—"}</td>
              <td>
                {r.nextExpiration ? (
                  <>
                    {r.nextExpiration.coverage}: {r.nextExpiration.expires}{" "}
                    <span className="muted">({when(r.nextExpiration.daysLeft)})</span>
                  </>
                ) : (
                  "—"
                )}
              </td>
              <td>{r.lastUpload ? r.lastUpload.toLocaleDateString("en-US") : <span className="muted">Never</span>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">No franchisees match.</td></tr>}
        </tbody>
      </table>

      <h2 id="expiring">Expiring in the next 90 days</h2>
      <ExpiryTable rows={s.expirations} empty="Nothing expires in the next 90 days." />

      <h2 id="lapsed">Lapsed: expired with no renewal uploaded</h2>
      <ExpiryTable rows={s.lapsed} empty="No lapsed policies." lapsed />
    </>
  );
}
