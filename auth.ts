import "server-only";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { franchisees, franchisors, users } from "@/db/schema";
import { db } from "./db";
import { recordAudit } from "./audit";
import { can, type Capability, type SessionUser } from "./permissions";
import { SESSION_COOKIE, SESSION_HOURS, signSession, verifySession } from "./session-token";

const BCRYPT_ROUNDS = 12;
let dummyHash: string | undefined;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

// Same error for unknown email and wrong password, so the login form
// does not reveal which emails exist.
export async function logIn(email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const fail = { ok: false as const, error: "Email or password is incorrect." };
  const user = await db.query.users.findFirst({ where: eq(users.email, email.trim().toLowerCase()) });
  if (!user || !(await accountUsable(user))) {
    // Spend the same time as a real check so timing doesn't reveal the email.
    dummyHash ??= await bcrypt.hash("not-a-real-password", BCRYPT_ROUNDS);
    await bcrypt.compare(password, dummyHash);
    return fail;
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    await recordAudit({
      actorId: user.id,
      franchisorId: user.franchisorId,
      action: "user.login_failed",
      entityType: "User",
      entityId: user.id,
    });
    return fail;
  }

  const token = await signSession({
    sub: user.id,
    role: user.role,
    franchisorId: user.franchisorId,
    franchiseeId: user.franchiseeId,
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await recordAudit({
    actorId: user.id,
    franchisorId: user.franchisorId,
    action: "user.login",
    entityType: "User",
    entityId: user.id,
  });
  return { ok: true };
}

export async function logOut() {
  const user = await getCurrentUser();
  (await cookies()).delete(SESSION_COOKIE);
  if (user) {
    await recordAudit({
      actorId: user.id,
      franchisorId: user.franchisorId,
      action: "user.logout",
      entityType: "User",
      entityId: user.id,
    });
  }
}

// A user can sign in only if they, their franchisor and their franchisee
// (where they have one) are all active.
async function accountUsable(u: { active: boolean; franchisorId: string | null; franchiseeId: string | null }) {
  if (!u.active) return false;
  if (u.franchisorId) {
    const f = await db.query.franchisors.findFirst({ where: eq(franchisors.id, u.franchisorId) });
    if (!f?.active) return false;
  }
  if (u.franchiseeId) {
    const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, u.franchiseeId) });
    if (!f?.active) return false;
  }
  return true;
}

export type CurrentUser = SessionUser & { name: string; email: string };

// Reads the session and re-checks the user in the database, so a
// deactivated user loses access immediately.
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const claims = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!claims) return null;
  const user = await db.query.users.findFirst({ where: eq(users.id, claims.sub) });
  if (!user || !(await accountUsable(user))) return null;
  return {
    id: user.id,
    role: user.role,
    franchisorId: user.franchisorId,
    franchiseeId: user.franchiseeId,
    name: user.name,
    email: user.email,
  };
}

export async function requireUser(capability?: Capability): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (capability && !can(user, capability)) redirect("/dashboard?denied=1");
  return user;
}
