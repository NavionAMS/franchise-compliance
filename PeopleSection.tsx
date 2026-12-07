import { and, asc, eq, gt, isNull, type SQL } from "drizzle-orm";
import { invites, users } from "@/db/schema";
import { db } from "@/lib/db";
import { inviteUser, revokeInvite, setUserActive } from "@/lib/actions";
import { canInvite, type Role, type SessionUser } from "@/lib/permissions";
import { ActionForm } from "./ActionForm";

type Props = {
  viewer: SessionUser;
  title: string;
  role: Role;
  franchisorId: string | null;
  franchiseeId: string | null;
};

const eqOrNull = (col: typeof users.franchisorId | typeof invites.franchisorId, v: string | null): SQL =>
  v === null ? isNull(col) : eq(col, v);

// Users of one kind (e.g. the franchisor users of one franchisor), their
// open invites, and a form to invite another — shown only to people allowed
// to invite this kind of user.
export async function PeopleSection({ viewer, title, role, franchisorId, franchiseeId }: Props) {
  const target = { role, franchisorId, franchiseeId };
  const manage = canInvite(viewer, target);

  const people = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.role, role),
        eqOrNull(users.franchisorId, franchisorId),
        franchiseeId ? eq(users.franchiseeId, franchiseeId) : undefined,
      ),
    )
    .orderBy(asc(users.name));

  const pending = manage
    ? await db
        .select()
        .from(invites)
        .where(
          and(
            eq(invites.role, role),
            eqOrNull(invites.franchisorId, franchisorId),
            franchiseeId ? eq(invites.franchiseeId, franchiseeId) : undefined,
            isNull(invites.acceptedAt),
            isNull(invites.revokedAt),
            gt(invites.expiresAt, new Date()),
          ),
        )
        .orderBy(asc(invites.createdAt))
    : [];

  return (
    <section>
      <h2>{title}</h2>
      <table>
        <thead>
          <tr><th>Name</th><th>Email</th><th>Status</th><th>Last sign-in</th>{manage && <th />}</tr>
        </thead>
        <tbody>
          {people.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              <td>{p.email}</td>
              <td>{p.active ? <span className="badge">Active</span> : <span className="badge off">Deactivated</span>}</td>
              <td className="muted">{p.lastLoginAt ? p.lastLoginAt.toLocaleDateString("en-US") : "Never"}</td>
              {manage && (
                <td>
                  {p.id !== viewer.id && (
                    <ActionForm action={setUserActive} submitLabel={p.active ? "Deactivate" : "Reactivate"} inline variant={p.active ? "danger" : "link"}>
                      <input type="hidden" name="userId" value={p.id} />
                      <input type="hidden" name="active" value={p.active ? "false" : "true"} />
                    </ActionForm>
                  )}
                </td>
              )}
            </tr>
          ))}
          {pending.map((i) => (
            <tr key={i.id}>
              <td>{i.name}</td>
              <td>{i.email}</td>
              <td><span className="badge">Invited</span></td>
              <td className="muted">Expires {i.expiresAt.toLocaleDateString("en-US")}</td>
              <td>
                <ActionForm action={revokeInvite} submitLabel="Revoke invite" inline variant="danger">
                  <input type="hidden" name="inviteId" value={i.id} />
                </ActionForm>
              </td>
            </tr>
          ))}
          {people.length === 0 && pending.length === 0 && (
            <tr><td colSpan={manage ? 5 : 4} className="muted">No users yet.</td></tr>
          )}
        </tbody>
      </table>

      {manage && (
        <>
          <h3>Invite a user</h3>
          <ActionForm action={inviteUser} submitLabel="Create invite link">
            <input type="hidden" name="role" value={role} />
            {franchisorId && <input type="hidden" name="franchisorId" value={franchisorId} />}
            {franchiseeId && <input type="hidden" name="franchiseeId" value={franchiseeId} />}
            <label htmlFor={`name-${role}`}>Name</label>
            <input id={`name-${role}`} name="name" required />
            <label htmlFor={`email-${role}`}>Email</label>
            <input id={`email-${role}`} name="email" type="email" required />
          </ActionForm>
        </>
      )}
    </section>
  );
}
