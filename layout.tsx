import Link from "next/link";
import { redirect } from "next/navigation";
import { logOut, requireUser } from "@/lib/auth";

const ROLE_LABEL = {
  BROKERAGE_ADMIN: "Brokerage admin",
  FRANCHISOR: "Franchisor",
  FRANCHISEE: "Franchisee",
} as const;

async function logoutAction() {
  "use server";
  await logOut();
  redirect("/login");
}

// Shared frame for every signed-in page. Each page still checks its own
// permissions; this only builds the header and navigation.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  return (
    <main>
      <header className="top">
        <div>
          <strong>Franchise Compliance</strong>
          <nav className="main">
            <Link href="/dashboard">Dashboard</Link>
            {user.role === "BROKERAGE_ADMIN" && <Link href="/franchisors">Franchisors</Link>}
            {user.role === "BROKERAGE_ADMIN" && <Link href="/admins">Brokerage team</Link>}
            {user.role === "FRANCHISOR" && <Link href={`/franchisors/${user.franchisorId}`}>My franchise</Link>}
            {user.role === "FRANCHISOR" && <Link href={`/franchisors/${user.franchisorId}/requirements`}>Requirements</Link>}
            {user.role === "FRANCHISOR" && <Link href="/review">Review queue</Link>}
            {(user.role === "BROKERAGE_ADMIN" || user.role === "FRANCHISOR") && <Link href="/emails">Emails</Link>}
            {user.role === "FRANCHISEE" && <Link href={`/franchisees/${user.franchiseeId}`}>My business</Link>}
          </nav>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="muted">
            {user.name} · {ROLE_LABEL[user.role]}
          </div>
          <form action={logoutAction}>
            <button className="link" type="submit">Sign out</button>
          </form>
        </div>
      </header>
      {children}
    </main>
  );
}
