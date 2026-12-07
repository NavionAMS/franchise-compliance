import { getCurrentUser } from "@/lib/auth";
import { can, canAccessFranchisor } from "@/lib/permissions";
import { franchisorSummary } from "@/lib/dashboard";
import { STATUS_INFO } from "@/lib/status";

const cell = (v: string | number) => {
  const s = String(v);
  // Quote everything; neutralise spreadsheet formulas.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

// Compliance list as CSV, one row per location, for brokerage admins and
// the franchisor's own users.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return new Response("Not signed in", { status: 401 });
  if (user.role === "FRANCHISEE" || !can(user, "compliance.view") || !canAccessFranchisor(user, id)) {
    return new Response("Not found", { status: 404 });
  }
  const s = await franchisorSummary(id);
  if (!s) return new Response("Not found", { status: 404 });

  const lines = [["Franchisee", "Franchisee status", "Location", "Location status", "Open deficiencies", "Next expiration", "Expires", "Last upload"]];
  for (const r of s.rows) {
    const locs = r.locationStatuses.length ? r.locationStatuses : [{ label: "", status: r.status }];
    for (const l of locs) {
      lines.push([
        r.name,
        STATUS_INFO[r.status].label,
        l.label,
        STATUS_INFO[l.status].label,
        String(r.activeDeficiencies),
        r.nextExpiration?.coverage ?? "",
        r.nextExpiration?.expires ?? "",
        r.lastUpload ? r.lastUpload.toISOString().slice(0, 10) : "",
      ]);
    }
  }
  const csv = lines.map((l) => l.map(cell).join(",")).join("\r\n");
  const name = `${s.name.replace(/[^\w]+/g, "-")}-compliance-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
