import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canAccessFranchisor } from "@/lib/permissions";
import { franchisorSummary } from "@/lib/dashboard";
import { FranchisorDashboard } from "@/components/FranchisorDashboard";

// A franchisor's dashboard as brokerage staff see it (franchisors use /dashboard).
export default async function FranchisorDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser("compliance.view");
  if (user.role === "FRANCHISOR" && user.franchisorId === id) redirect("/dashboard");
  if (user.role !== "BROKERAGE_ADMIN" || !canAccessFranchisor(user, id)) notFound();
  const s = await franchisorSummary(id);
  if (!s) notFound();
  return (
    <>
      <div className="crumbs"><Link href="/dashboard">Overview</Link> / <Link href={`/franchisors/${id}`}>{s.name}</Link> /</div>
      <h1>{s.name}: compliance dashboard</h1>
      <FranchisorDashboard s={s} basePath={`/franchisors/${id}/dashboard`} filter={sp.status} q={sp.q} showReviewLink={false} />
    </>
  );
}
