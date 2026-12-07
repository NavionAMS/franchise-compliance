// Signing and checking session tokens. Works in both the Node server and
// Next.js middleware (edge runtime), so it uses only `jose`.
import { SignJWT, jwtVerify } from "jose";
import type { Role } from "./permissions";

export const SESSION_COOKIE = "fc_session";
export const SESSION_HOURS = 8;

export type SessionClaims = {
  sub: string; // user id
  role: Role;
  franchisorId: string | null;
  franchiseeId: string | null;
};

function key(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters");
  }
  return new TextEncoder().encode(secret);
}

export async function signSession(claims: SessionClaims): Promise<string> {
  return new SignJWT({
    role: claims.role,
    franchisorId: claims.franchisorId,
    franchiseeId: claims.franchiseeId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_HOURS}h`)
    .sign(key());
}

export async function verifySession(token: string | undefined): Promise<SessionClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string") return null;
    return {
      sub: payload.sub,
      role: payload.role as Role,
      franchisorId: (payload.franchisorId as string | null) ?? null,
      franchiseeId: (payload.franchiseeId as string | null) ?? null,
    };
  } catch {
    return null;
  }
}
