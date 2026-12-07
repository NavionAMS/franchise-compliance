"use server";
// Server actions for step 2: setting up franchisors, franchisees, locations
// and users. Every action re-checks the signed-in user's permissions and
// tenant, validates input, and writes to the audit log.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq, like, or } from "drizzle-orm";
import { z } from "zod";
import { franchisees, franchisors, invites, locations, users } from "@/db/schema";
import { db } from "./db";
import { recordAudit } from "./audit";
import { getCurrentUser, type CurrentUser } from "./auth";
import { can, canAccessFranchisee, canInvite, type Capability } from "./permissions";
import { acceptInvite, createInvite, InviteError } from "./invites";

export type ActionResult = { ok?: string; error?: string; link?: string };

async function actor(capability?: Capability): Promise<CurrentUser | ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { error: "Please sign in again." };
  if (capability && !can(user, capability)) return { error: "You don't have permission to do that." };
  return user;
}
const isResult = (x: CurrentUser | ActionResult): x is ActionResult => !("role" in x);

function firstIssue(e: z.ZodError): string {
  return e.issues[0]?.message ?? "Please check the form.";
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "franchisor";
}

const text = (label: string, max = 200) =>
  z.string({ required_error: `${label} is required.` }).trim().min(1, `${label} is required.`).max(max);
const email = z.string().trim().toLowerCase().email("Enter a valid email address.");

// ---------- Franchisors ----------

const FranchisorForm = z.object({ name: text("Name") });

export async function createFranchisor(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("franchisor.manage");
  if (isResult(user)) return user;
  const parsed = FranchisorForm.safeParse({ name: fd.get("name") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const base = slugify(parsed.data.name);
  const taken = await db
    .select({ slug: franchisors.slug })
    .from(franchisors)
    .where(or(eq(franchisors.slug, base), like(franchisors.slug, `${base}-%`)));
  const takenSet = new Set(taken.map((t) => t.slug));
  let slug = base;
  for (let n = 2; takenSet.has(slug); n++) slug = `${base}-${n}`;

  const [row] = await db.insert(franchisors).values({ name: parsed.data.name, slug }).returning();
  await recordAudit({
    actorId: user.id,
    franchisorId: row.id,
    action: "franchisor.create",
    entityType: "Franchisor",
    entityId: row.id,
    details: { name: row.name },
  });
  revalidatePath("/franchisors");
  return { ok: `Added ${row.name}.` };
}

// ---------- Franchisees ----------

const FranchiseeForm = z.object({
  franchisorId: text("Franchisor"),
  legalName: text("Legal name"),
  contactEmail: email,
});

export async function createFranchisee(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("franchisee.manage");
  if (isResult(user)) return user;
  const parsed = FranchiseeForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { franchisorId, legalName, contactEmail } = parsed.data;

  const franchisor = await db.query.franchisors.findFirst({ where: eq(franchisors.id, franchisorId) });
  if (!franchisor) return { error: "Franchisor not found." };

  const [row] = await db.insert(franchisees).values({ franchisorId, legalName, contactEmail }).returning();
  await recordAudit({
    actorId: user.id,
    franchisorId,
    action: "franchisee.create",
    entityType: "Franchisee",
    entityId: row.id,
    details: { legalName, contactEmail },
  });
  revalidatePath(`/franchisors/${franchisorId}`);
  return { ok: `Added ${legalName}.` };
}

export async function setFranchiseeActive(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("franchisee.manage");
  if (isResult(user)) return user;
  const id = String(fd.get("franchiseeId") ?? "");
  const active = fd.get("active") === "true";
  const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, id) });
  if (!f) return { error: "Franchisee not found." };

  await db.update(franchisees).set({ active }).where(eq(franchisees.id, id));
  await recordAudit({
    actorId: user.id,
    franchisorId: f.franchisorId,
    action: active ? "franchisee.reactivate" : "franchisee.deactivate",
    entityType: "Franchisee",
    entityId: id,
  });
  revalidatePath(`/franchisees/${id}`);
  revalidatePath(`/franchisors/${f.franchisorId}`);
  return { ok: active ? "Franchisee reactivated." : "Franchisee deactivated." };
}

// ---------- Locations ----------

const LocationForm = z.object({
  franchiseeId: text("Franchisee"),
  unitNumber: z.string().trim().max(50).optional(),
  address: text("Address", 300),
  openDate: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || !Number.isNaN(Date.parse(v)), "Enter a valid open date."),
});

export async function createLocation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("franchisee.manage");
  if (isResult(user)) return user;
  const parsed = LocationForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { franchiseeId, unitNumber, address, openDate } = parsed.data;

  const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, franchiseeId) });
  if (!f) return { error: "Franchisee not found." };

  const [row] = await db
    .insert(locations)
    .values({
      franchisorId: f.franchisorId, // always copied from the franchisee, never from the form
      franchiseeId,
      unitNumber: unitNumber || null,
      address,
      openDate: openDate ? new Date(openDate) : null,
    })
    .returning();
  await recordAudit({
    actorId: user.id,
    franchisorId: f.franchisorId,
    action: "location.create",
    entityType: "Location",
    entityId: row.id,
    details: { unitNumber, address },
  });
  revalidatePath(`/franchisees/${franchiseeId}`);
  return { ok: "Location added." };
}

// ---------- Users and invites ----------

const InviteForm = z.object({
  role: z.enum(["BROKERAGE_ADMIN", "FRANCHISOR", "FRANCHISEE"]),
  franchisorId: z.string().optional(),
  franchiseeId: z.string().optional(),
  name: text("Name"),
  email,
});

async function baseUrl(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function inviteUser(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("user.invite");
  if (isResult(user)) return user;
  const parsed = InviteForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { role, name } = parsed.data;
  let franchisorId = parsed.data.franchisorId || null;
  const franchiseeId = parsed.data.franchiseeId || null;

  // For franchisee users, the franchisor always comes from the franchisee record.
  if (franchiseeId) {
    const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, franchiseeId) });
    if (!f) return { error: "Franchisee not found." };
    if (!canAccessFranchisee(user, f)) return { error: "You don't have permission to do that." };
    franchisorId = f.franchisorId;
  }
  const target = { role, franchisorId, franchiseeId };
  if (!canInvite(user, target)) return { error: "You don't have permission to invite this user." };

  try {
    const { token } = await createInvite(user, { ...target, name, email: parsed.data.email });
    revalidatePath("/", "layout");
    return {
      ok: `Invite created for ${parsed.data.email}. Send them this link (valid 7 days, one use):`,
      link: `${await baseUrl()}/invite/${token}`,
    };
  } catch (e) {
    if (e instanceof InviteError) return { error: e.message };
    throw e;
  }
}

export async function revokeInvite(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("user.invite");
  if (isResult(user)) return user;
  const id = String(fd.get("inviteId") ?? "");
  const inv = await db.query.invites.findFirst({ where: eq(invites.id, id) });
  if (!inv || inv.acceptedAt || inv.revokedAt) return { error: "Invite not found or already closed." };
  if (!canInvite(user, inv)) return { error: "You don't have permission to do that." };

  await db.update(invites).set({ revokedAt: new Date() }).where(eq(invites.id, id));
  await recordAudit({
    actorId: user.id,
    franchisorId: inv.franchisorId,
    action: "invite.revoke",
    entityType: "Invite",
    entityId: id,
    details: { email: inv.email },
  });
  revalidatePath("/", "layout");
  return { ok: `Invite for ${inv.email} revoked.` };
}

export async function setUserActive(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("user.invite");
  if (isResult(user)) return user;
  const id = String(fd.get("userId") ?? "");
  const active = fd.get("active") === "true";
  if (id === user.id) return { error: "You can't deactivate yourself." };
  const target = await db.query.users.findFirst({ where: eq(users.id, id) });
  if (!target) return { error: "User not found." };
  // Same rule as inviting: you can manage the users you could have invited.
  if (!canInvite(user, target)) return { error: "You don't have permission to do that." };

  await db.update(users).set({ active }).where(eq(users.id, id));
  await recordAudit({
    actorId: user.id,
    franchisorId: target.franchisorId,
    action: active ? "user.reactivate" : "user.deactivate",
    entityType: "User",
    entityId: id,
    details: { email: target.email },
  });
  revalidatePath("/", "layout");
  return { ok: active ? `${target.name} reactivated.` : `${target.name} deactivated.` };
}

// ---------- Accepting an invite (signed-out) ----------

const AcceptForm = z
  .object({
    token: z.string().min(10),
    password: z.string().min(12, "Use at least 12 characters.").max(200),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: "The passwords don't match.", path: ["confirm"] });

export async function acceptInviteAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const parsed = AcceptForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  try {
    await acceptInvite(parsed.data.token, parsed.data.password);
  } catch (e) {
    if (e instanceof InviteError) return { error: e.message };
    throw e;
  }
  redirect("/login?welcome=1");
}

