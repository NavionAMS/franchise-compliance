import { acceptInviteAction } from "@/lib/actions";
import { findUsableInvite } from "@/lib/invites";
import { ActionForm } from "@/components/ActionForm";

// Signed-out page: the invitee sets a password, which creates their account.
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await findUsableInvite(token);

  return (
    <main>
      <div className="card login">
        {!invite ? (
          <>
            <h1>Invite link not valid</h1>
            <p className="muted">
              This link has expired, been used, or been revoked. Ask whoever invited you to send a new one.
            </p>
          </>
        ) : (
          <>
            <h1>Welcome, {invite.name}</h1>
            <p className="muted">Set a password to finish creating your account for {invite.email}.</p>
            <ActionForm action={acceptInviteAction} submitLabel="Create account">
              <input type="hidden" name="token" value={token} />
              <label htmlFor="password">Password (at least 12 characters)</label>
              <input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required />
              <label htmlFor="confirm">Confirm password</label>
              <input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
            </ActionForm>
          </>
        )}
      </div>
    </main>
  );
}
