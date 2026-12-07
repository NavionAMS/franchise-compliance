import { requireUser } from "@/lib/auth";
import { PeopleSection } from "@/components/PeopleSection";

// Brokerage admins only: the brokerage team.
export default async function AdminsPage() {
  const user = await requireUser("franchisor.manage");
  return (
    <>
      <h1>Brokerage team</h1>
      <p className="muted">Brokerage admins set up franchisors and franchisees. They don&apos;t review certificates.</p>
      <PeopleSection viewer={user} title="Brokerage admins" role="BROKERAGE_ADMIN" franchisorId={null} franchiseeId={null} />
    </>
  );
}
