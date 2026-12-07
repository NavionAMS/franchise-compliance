import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { invites, users } from "@/db/schema";
import { db } from "./db";
import { recordAudit } from "./audit";
import { hashPassword } from "./auth";
import type { InviteTarget, SessionUser } from "./permissions";

export const INVITE_DAYS = 7;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export class InviteError extends Error {}

// Creates an invite and returns the one-time token for the sign-up link.
// The caller must already have checked canInvite() and tenant ownership.
export async function createInvite(
  actor: SessionUser,
  target: InviteTarget & { email: string; name: string },
): Promise<{ token: string; inviteId: string }> {
  const email = target.email.trim().toLowerCase();

  const existingUser = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (existingUser) throw new InviteError("A user with that email already exists.");

  const openInvite = await db.query.invites.findFirst({
    where: and(
      eq(invites.email, email),
      isNull(invites.acceptedAt),
      isNull(invites.revokedAt),
      gt(invites.expiresAt, new Date()),
    ),
  });
  if (openInvite) throw new InviteError("That email already has an open invite. Revoke it first to send a new one.");

  const token = randomBytes(32).toString("base64url");
  const [row] = await db
    .insert(invites)
    .values({
      tokenHash: hashToken(token),
      email,
      name: target.name.trim(),
      role: target.role,
      franchisorId: target.franchisorId,
      franchiseeId: target.franchiseeId,
      invitedById: actor.id,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 3600 * 1000),
    })
    .returning();

  await recordAudit({
    actorId: actor.id,
    franchisorId: target.franchisorId,
    action: "invite.create",
    entityType: "Invite",
    entityId: row.id,
    details: { email, role: target.role, franchiseeId: target.franchiseeId },
  });
  return { token, inviteId: row.id };
}

export async function findUsableInvite(token: string) {
  const invite = await db.query.invites.findFirst({ where: eq(invites.tokenHash, hashToken(token)) });
  if (!invite || invite.acceptedAt || invite.revokedAt || invite.expiresAt <= new Date()) return null;
  return invite;
}

// Accepting creates the user and closes the invite in one transaction.
export async function acceptInvite(token: string, password: string): Promise<void> {
  const invite = await findUsableInvite(token);
  if (!invite) throw new InviteError("This invite link is no longer valid.");
  const passwordHash = await hashPassword(password);

  await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(invites)
      .set({ acceptedAt: new Date() })
      .where(and(eq(invites.id, invite.id), isNull(invites.acceptedAt)))
      .returning();
    if (!claimed) throw new InviteError("This invite link has already been used.");

    const [user] = await tx
      .insert(users)
      .values({
        email: invite.email,
        name: invite.name,
        passwordHash,
        role: invite.role,
        franchisorId: invite.franchisorId,
        franchiseeId: invite.franchiseeId,
      })
      .returning();

    await recordAudit(
      {
        actorId: user.id,
        franchisorId: invite.franchisorId,
        action: "invite.accept",
        entityType: "User",
        entityId: user.id,
        details: { inviteId: invite.id },
      },
      tx,
    );
  });
}
