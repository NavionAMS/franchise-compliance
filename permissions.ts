// Roles, capabilities and tenant rules.
// Pure functions (no database access) so they can be unit tested.

export type Role = "BROKERAGE_ADMIN" | "FRANCHISOR" | "FRANCHISEE";

export type SessionUser = {
  id: string;
  role: Role;
  franchisorId: string | null;
  franchiseeId: string | null;
};

// What each role may do. Later steps add to this list.
export const CAPABILITIES = {
  "franchisor.manage": ["BROKERAGE_ADMIN"],
  "franchisee.manage": ["BROKERAGE_ADMIN"],
  "user.invite": ["BROKERAGE_ADMIN", "FRANCHISOR"],
  "requirements.edit": ["FRANCHISOR"],
  "requirements.view": ["BROKERAGE_ADMIN", "FRANCHISOR", "FRANCHISEE"],
  "franchisee.classify": ["BROKERAGE_ADMIN", "FRANCHISOR"], // assign brand / size tier
  "certificate.upload": ["FRANCHISEE"],
  "certificate.review": ["FRANCHISOR"], // accept a reading or request a re-upload
  "deficiency.decide": ["FRANCHISOR"], // approve, edit or dismiss
  "compliance.view": ["BROKERAGE_ADMIN", "FRANCHISOR", "FRANCHISEE"],
  "audit.view": ["BROKERAGE_ADMIN", "FRANCHISOR"],
} as const satisfies Record<string, readonly Role[]>;

export type Capability = keyof typeof CAPABILITIES;

export function can(user: Pick<SessionUser, "role">, capability: Capability): boolean {
  return (CAPABILITIES[capability] as readonly Role[]).includes(user.role);
}

// A user record must carry the tenant links its role needs.
export function validateUserShape(u: {
  role: Role;
  franchisorId: string | null;
  franchiseeId: string | null;
}): string | null {
  if (u.role === "BROKERAGE_ADMIN") {
    if (u.franchisorId || u.franchiseeId) return "Brokerage admins are not tied to a franchisor.";
    return null;
  }
  if (!u.franchisorId) return "Franchisor and franchisee users must belong to a franchisor.";
  if (u.role === "FRANCHISOR" && u.franchiseeId) return "Franchisor users are not tied to a franchisee.";
  if (u.role === "FRANCHISEE" && !u.franchiseeId) return "Franchisee users must belong to a franchisee.";
  return null;
}

export type InviteTarget = {
  role: Role;
  franchisorId: string | null;
  franchiseeId: string | null;
};

// Who may invite whom. (That the franchisee belongs to the franchisor
// is checked against the database by the caller.)
//  - Brokerage admins may invite anyone.
//  - Franchisor users may invite other users of their own franchisor,
//    and users for their own franchisees.
//  - Franchisee users may not invite.
export function canInvite(actor: SessionUser, target: InviteTarget): boolean {
  if (validateUserShape(target) !== null) return false;
  if (actor.role === "BROKERAGE_ADMIN") return true;
  if (actor.role !== "FRANCHISOR" || !actor.franchisorId) return false;
  if (target.role === "BROKERAGE_ADMIN") return false;
  return target.franchisorId === actor.franchisorId;
}

export function canAccessFranchisor(user: SessionUser, franchisorId: string): boolean {
  if (user.role === "BROKERAGE_ADMIN") return true;
  return user.franchisorId === franchisorId;
}

export function canAccessFranchisee(
  user: SessionUser,
  franchisee: { id: string; franchisorId: string },
): boolean {
  if (user.role === "BROKERAGE_ADMIN") return true;
  if (user.franchisorId !== franchisee.franchisorId) return false;
  if (user.role === "FRANCHISOR") return true;
  return user.franchiseeId === franchisee.id;
}

// Filter to add to every franchisee query so a user only ever sees
// rows they are allowed to see.
export function franchiseeScope(user: SessionUser): { franchisorId?: string; id?: string } {
  if (user.role === "BROKERAGE_ADMIN") return {};
  if (!user.franchisorId) throw new Error("User has no franchisor");
  if (user.role === "FRANCHISOR") return { franchisorId: user.franchisorId };
  if (!user.franchiseeId) throw new Error("Franchisee user has no franchisee");
  return { franchisorId: user.franchisorId, id: user.franchiseeId };
}

// Filter for any record that carries franchisorId (locations, audit log, ...).
export function franchisorScope(user: SessionUser): { franchisorId?: string } {
  if (user.role === "BROKERAGE_ADMIN") return {};
  if (!user.franchisorId) throw new Error("User has no franchisor");
  return { franchisorId: user.franchisorId };
}
