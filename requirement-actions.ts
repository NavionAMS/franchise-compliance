"use server";
// Server actions for step 3: the requirement builder, brands, size tiers,
// and assigning a brand to a location / a size tier to a franchisee.
// Only franchisor users edit requirements (the franchisor builds them);
// brokerage admins and franchisors can assign brands and sizes.
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  brands,
  coverageLimits,
  coverageLines,
  coverageRequirements,
  endorsementRequirements,
  franchisees,
  locations,
  requirementSets,
  sizeTiers,
} from "@/db/schema";
import { db } from "./db";
import { recordAudit } from "./audit";
import { actor, DENIED, firstIssue, isResult, text, type ActionResult } from "./action-helpers";
import type { CurrentUser } from "./auth";
import { canAccessFranchisee, canAccessFranchisor } from "./permissions";
import { COVERAGE_TYPES, ENDORSEMENT_TYPES, canonicalCoverage, parseDollars } from "./coverage";
import { coverageChoices } from "./requirements-db";
import { recheckFranchisee, recheckFranchisor, safely } from "./compliance-db";

const reqPath = (franchisorId: string) => `/franchisors/${franchisorId}/requirements`;

// Loads a set the user may edit (their own franchisor's), or returns null.
async function editableSet(user: CurrentUser, setId: string) {
  const set = await db.query.requirementSets.findFirst({ where: eq(requirementSets.id, setId) });
  if (!set || !canAccessFranchisor(user, set.franchisorId)) return null;
  return set;
}

function changed(user: CurrentUser, franchisorId: string, setId: string, action: string, details: unknown) {
  revalidatePath(reqPath(franchisorId), "layout");
  // Requirements changed: re-check every franchisee of this franchisor.
  after(() => safely(() => recheckFranchisor(franchisorId)));
  return recordAudit({ actorId: user.id, franchisorId, action, entityType: "RequirementSet", entityId: setId, details });
}

// ---------- Brands and size tiers ----------

const NamedForm = z.object({ franchisorId: text("Franchisor"), name: text("Name", 100) });

async function addNamed(kind: "brand" | "sizeTier", fd: FormData): Promise<ActionResult> {
  const user = await actor("requirements.edit");
  if (isResult(user)) return user;
  const parsed = NamedForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { franchisorId, name } = parsed.data;
  if (!canAccessFranchisor(user, franchisorId)) return DENIED;

  const table = kind === "brand" ? brands : sizeTiers;
  const [row] = await db.insert(table).values({ franchisorId, name }).onConflictDoNothing().returning();
  if (!row) return { error: `"${name}" already exists.` };
  await recordAudit({
    actorId: user.id,
    franchisorId,
    action: kind === "brand" ? "brand.create" : "size_tier.create",
    entityType: kind === "brand" ? "Brand" : "SizeTier",
    entityId: row.id,
    details: { name },
  });
  revalidatePath(reqPath(franchisorId));
  return { ok: `Added ${name}.` };
}

export async function addBrand(_: ActionResult, fd: FormData) {
  return addNamed("brand", fd);
}
export async function addSizeTier(_: ActionResult, fd: FormData) {
  return addNamed("sizeTier", fd);
}

// ---------- Coverage lines ----------

const LineForm = z.object({
  franchisorId: text("Franchisor"),
  name: text("Coverage name", 100),
  aliases: z.string().max(500).optional(),
});

// Adds a coverage line beyond the standard list, e.g. "Food Contamination",
// with other names it may be printed under on certificates.
export async function addCoverageLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("requirements.edit");
  if (isResult(user)) return user;
  const parsed = LineForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { franchisorId, name } = parsed.data;
  if (!canAccessFranchisor(user, franchisorId)) return DENIED;
  const known = canonicalCoverage(name);
  if ((COVERAGE_TYPES as readonly string[]).includes(known)) {
    return { error: `"${name}" is already on the standard list as ${known}. Choose it when adding a coverage.` };
  }
  const aliases = [...new Set((parsed.data.aliases ?? "").split(",").map((a) => a.trim()).filter(Boolean))].slice(0, 10);
  const [row] = await db.insert(coverageLines).values({ franchisorId, name, aliases }).onConflictDoNothing().returning();
  if (!row) return { error: `"${name}" already exists.` };
  await recordAudit({
    actorId: user.id,
    franchisorId,
    action: "coverage_line.create",
    entityType: "CoverageLine",
    entityId: row.id,
    details: { name, aliases },
  });
  revalidatePath(reqPath(franchisorId), "layout");
  return { ok: `Added ${name}. You can now require it in any rule set.` };
}

export async function removeCoverageLine(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("requirements.edit");
  if (isResult(user)) return user;
  const line = await db.query.coverageLines.findFirst({ where: eq(coverageLines.id, String(fd.get("id") ?? "")) });
  if (!line || !canAccessFranchisor(user, line.franchisorId)) return DENIED;
  const used = await db
    .select({ id: coverageRequirements.id })
    .from(coverageRequirements)
    .innerJoin(requirementSets, eq(coverageRequirements.setId, requirementSets.id))
    .where(and(eq(requirementSets.franchisorId, line.franchisorId), eq(coverageRequirements.coverageType, line.name)))
    .limit(1);
  if (used.length) return { error: `${line.name} is used in a rule set. Remove it there first.` };
  await db.delete(coverageLines).where(eq(coverageLines.id, line.id));
  await recordAudit({
    actorId: user.id,
    franchisorId: line.franchisorId,
    action: "coverage_line.delete",
    entityType: "CoverageLine",
    entityId: line.id,
    details: { name: line.name },
  });
  revalidatePath(reqPath(line.franchisorId), "layout");
  return { ok: `Removed ${line.name}.` };
}

// ---------- Requirement sets ----------

const SpecificSetForm = z.object({
  franchisorId: text("Franchisor"),
  target: z.string().regex(/^(BRAND|SIZE_TIER|LOCATION):.+$/, "Choose what the rule applies to."),
});

export async function createSpecificSet(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("requirements.edit");
  if (isResult(user)) return user;
  const parsed = SpecificSetForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { franchisorId } = parsed.data;
  if (!canAccessFranchisor(user, franchisorId)) return DENIED;
  const [scopeType, scopeId] = parsed.data.target.split(":") as ["BRAND" | "SIZE_TIER" | "LOCATION", string];

  // The brand / size tier / location must belong to this franchisor.
  const owner =
    scopeType === "BRAND"
      ? await db.query.brands.findFirst({ where: eq(brands.id, scopeId) })
      : scopeType === "SIZE_TIER"
        ? await db.query.sizeTiers.findFirst({ where: eq(sizeTiers.id, scopeId) })
        : await db.query.locations.findFirst({ where: eq(locations.id, scopeId) });
  if (!owner || owner.franchisorId !== franchisorId) return { error: "Not found." };

  const [row] = await db
    .insert(requirementSets)
    .values({ franchisorId, scopeType, scopeId })
    .onConflictDoNothing()
    .returning();
  if (!row) return { error: "There is already a rule set for that. Open it from the list to edit it." };
  await changed(user, franchisorId, row.id, "requirement_set.create", { scopeType, scopeId });
  return { ok: "Rule set created. Open it from the list to add coverages." };
}

export async function deleteSpecificSet(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("requirements.edit");
  if (isResult(user)) return user;
  const set = await editableSet(user, String(fd.get("setId") ?? ""));
  if (!set) return DENIED;
  if (set.scopeType === "FRANCHISE") return { error: "The franchise-wide set can't be deleted." };
  await db.delete(requirementSets).where(eq(requirementSets.id, set.id));
  await changed(user, set.franchisorId, set.id, "requirement_set.delete", { scopeType: set.scopeType, scopeId: set.scopeId });
  return { ok: "Rule set deleted." };
}

const DetailsForm = z.object({
  setId: text("Set"),
  fddName: z.string().trim().max(200).optional(),
  fddDate: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date."),
  certificateHolder: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export async function saveSetDetails(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("requirements.edit");
  if (isResult(user)) return user;
  const parsed = DetailsForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const set = await editableSet(user, parsed.data.setId);
  if (!set) return DENIED;
  const values = {
    fddName: parsed.data.fddName || null,
    fddDate: parsed.data.fddDate || null,
    certificateHolder: parsed.data.certificateHolder || null,
    notes: parsed.data.notes || null,
  };
  await db.update(requirementSets).set(values).where(eq(requirementSets.id, set.id));
  await changed(user, set.franchisorId, set.id, "requirement_set.update", values);
  return { ok: "Saved." };
}

// ---------- Coverages ----------

const LIMIT_ROWS = 6;

const CoverageForm = z.object({
  setId: text("Set"),
  coverageType: text("Coverage"),
  mode: z.enum(["required", "not_required"]),
  statutory: z.string().optional(),
  umbrellaCounts: z.string().optional(),
});

export async function addCoverage(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("requirements.edit");
  if (isResult(user)) return user;
  const parsed = CoverageForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const set = await editableSet(user, parsed.data.setId);
  if (!set) return DENIED;
  if (!(await coverageChoices(set.franchisorId)).includes(parsed.data.coverageType)) return { error: "Choose a coverage." };
  const required = parsed.data.mode === "required";
  if (!required && set.scopeType === "FRANCHISE") {
    return { error: "Franchise-wide coverages are always required. Use a specific rule set to exempt someone." };
  }
  const statutory = required && parsed.data.statutory === "on";
  const umbrellaCounts = required && parsed.data.umbrellaCounts === "on";
  if (umbrellaCounts && parsed.data.coverageType !== "Automobile Liability") {
    return { error: "The umbrella option is for Automobile Liability. (General liability always counts the umbrella.)" };
  }

  const limits: { limitName: string; minAmount: number }[] = [];
  for (let i = 0; i < LIMIT_ROWS; i++) {
    const name = String(fd.get(`limitName${i}`) ?? "").trim();
    const amount = String(fd.get(`amount${i}`) ?? "").trim();
    if (!name && !amount) continue;
    if (!name) return { error: `Limit ${i + 1}: enter a limit name.` };
    const n = parseDollars(amount);
    if (n === null) return { error: `Limit ${i + 1}: enter an amount like 1,000,000 or 1M.` };
    limits.push({ limitName: name.slice(0, 100), minAmount: n });
  }
  if (required && !statutory && limits.length === 0) {
    return { error: "Add at least one minimum limit, or tick Statutory." };
  }

  const existing = await db.query.coverageRequirements.findFirst({
    where: and(eq(coverageRequirements.setId, set.id), eq(coverageRequirements.coverageType, parsed.data.coverageType)),
  });
  if (existing) return { error: `${parsed.data.coverageType} is already in this set. Remove it first to change it.` };

  await db.transaction(async (tx) => {
    const [c] = await tx
      .insert(coverageRequirements)
      .values({ setId: set.id, coverageType: parsed.data.coverageType, required, statutory, umbrellaCounts })
      .returning();
    if (required && limits.length) {
      await tx.insert(coverageLimits).values(limits.map((l) => ({ ...l, coverageRequirementId: c.id })));
    }
  });
  await changed(user, set.franchisorId, set.id, "coverage_requirement.add", {
    coverageType: parsed.data.coverageType,
    required,
    statutory,
    umbrellaCounts,
    limits,
  });
  return { ok: `${parsed.data.coverageType} added.` };
}

export async function removeCoverage(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("requirements.edit");
  if (isResult(user)) return user;
  const c = await db.query.coverageRequirements.findFirst({
    where: eq(coverageRequirements.id, String(fd.get("id") ?? "")),
  });
  if (!c) return { error: "Not found." };
  const set = await editableSet(user, c.setId);
  if (!set) return DENIED;
  await db.delete(coverageRequirements).where(eq(coverageRequirements.id, c.id));
  await changed(user, set.franchisorId, set.id, "coverage_requirement.remove", { coverageType: c.coverageType });
  return { ok: `${c.coverageType} removed.` };
}

// ---------- Endorsements ----------

const EndorsementForm = z.object({
  setId: text("Set"),
  coverageType: text("Coverage"),
  endorsementType: z.enum(ENDORSEMENT_TYPES, { errorMap: () => ({ message: "Choose an endorsement." }) }),
  wording: z.string().trim().max(500).optional(),
  mode: z.enum(["required", "not_required"]),
});

export async function addEndorsement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("requirements.edit");
  if (isResult(user)) return user;
  const parsed = EndorsementForm.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const set = await editableSet(user, parsed.data.setId);
  if (!set) return DENIED;
  if (!(await coverageChoices(set.franchisorId)).includes(parsed.data.coverageType)) return { error: "Choose a coverage." };
  const required = parsed.data.mode === "required";
  if (!required && set.scopeType === "FRANCHISE") {
    return { error: "Franchise-wide endorsements are always required. Use a specific rule set to exempt someone." };
  }
  const { coverageType, endorsementType } = parsed.data;

  const [row] = await db
    .insert(endorsementRequirements)
    .values({ setId: set.id, coverageType, endorsementType, wording: parsed.data.wording || null, required })
    .onConflictDoNothing()
    .returning();
  if (!row) return { error: `${endorsementType} on ${coverageType} is already in this set. Remove it first to change it.` };
  await changed(user, set.franchisorId, set.id, "endorsement_requirement.add", {
    coverageType,
    endorsementType,
    wording: row.wording,
    required,
  });
  return { ok: `${endorsementType} on ${coverageType} added.` };
}

export async function removeEndorsement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("requirements.edit");
  if (isResult(user)) return user;
  const e = await db.query.endorsementRequirements.findFirst({
    where: eq(endorsementRequirements.id, String(fd.get("id") ?? "")),
  });
  if (!e) return { error: "Not found." };
  const set = await editableSet(user, e.setId);
  if (!set) return DENIED;
  await db.delete(endorsementRequirements).where(eq(endorsementRequirements.id, e.id));
  await changed(user, set.franchisorId, set.id, "endorsement_requirement.remove", {
    coverageType: e.coverageType,
    endorsementType: e.endorsementType,
  });
  return { ok: "Endorsement removed." };
}

// ---------- Assigning brand / size ----------

export async function setLocationBrand(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("franchisee.classify");
  if (isResult(user)) return user;
  const loc = await db.query.locations.findFirst({ where: eq(locations.id, String(fd.get("locationId") ?? "")) });
  if (!loc) return { error: "Location not found." };
  const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, loc.franchiseeId) });
  if (!f || !canAccessFranchisee(user, f)) return DENIED;
  const brandId = String(fd.get("brandId") ?? "") || null;
  if (brandId) {
    const b = await db.query.brands.findFirst({ where: eq(brands.id, brandId) });
    if (!b || b.franchisorId !== loc.franchisorId) return { error: "Brand not found." };
  }
  await db.update(locations).set({ brandId }).where(eq(locations.id, loc.id));
  await recordAudit({
    actorId: user.id,
    franchisorId: loc.franchisorId,
    action: "location.set_brand",
    entityType: "Location",
    entityId: loc.id,
    details: { brandId },
  });
  after(() => safely(() => recheckFranchisee(loc.franchiseeId, { trigger: "classification" })));
  revalidatePath(`/franchisees/${loc.franchiseeId}`);
  return { ok: "Brand saved." };
}

export async function setFranchiseeSizeTier(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await actor("franchisee.classify");
  if (isResult(user)) return user;
  const f = await db.query.franchisees.findFirst({ where: eq(franchisees.id, String(fd.get("franchiseeId") ?? "")) });
  if (!f || !canAccessFranchisee(user, f)) return DENIED;
  const sizeTierId = String(fd.get("sizeTierId") ?? "") || null;
  if (sizeTierId) {
    const t = await db.query.sizeTiers.findFirst({ where: eq(sizeTiers.id, sizeTierId) });
    if (!t || t.franchisorId !== f.franchisorId) return { error: "Size not found." };
  }
  await db.update(franchisees).set({ sizeTierId }).where(eq(franchisees.id, f.id));
  await recordAudit({
    actorId: user.id,
    franchisorId: f.franchisorId,
    action: "franchisee.set_size_tier",
    entityType: "Franchisee",
    entityId: f.id,
    details: { sizeTierId },
  });
  after(() => safely(() => recheckFranchisee(f.id, { trigger: "classification" })));
  revalidatePath(`/franchisees/${f.id}`);
  return { ok: "Size saved." };
}
