import "server-only";
import { eq } from "drizzle-orm";
import { brands, franchisees, locations, sizeTiers } from "@/db/schema";
import { db } from "./db";
import type { ScopeType } from "./requirements";

// Human-readable names for what each requirement set applies to.
export async function scopeLabels(franchisorId: string) {
  const [b, t, l] = await Promise.all([
    db.select().from(brands).where(eq(brands.franchisorId, franchisorId)),
    db.select().from(sizeTiers).where(eq(sizeTiers.franchisorId, franchisorId)),
    db
      .select({ id: locations.id, unitNumber: locations.unitNumber, address: locations.address, franchisee: franchisees.legalName })
      .from(locations)
      .innerJoin(franchisees, eq(locations.franchiseeId, franchisees.id))
      .where(eq(locations.franchisorId, franchisorId)),
  ]);
  const locLabel = (x: (typeof l)[number]) =>
    `${x.franchisee} · ${x.unitNumber ? `Unit ${x.unitNumber}, ` : ""}${x.address}`;
  const label = (scopeType: ScopeType, scopeId: string | null): string => {
    if (scopeType === "FRANCHISE") return "All franchisees";
    if (scopeType === "BRAND") return `Brand: ${b.find((x) => x.id === scopeId)?.name ?? "(deleted)"}`;
    if (scopeType === "SIZE_TIER") return `Size: ${t.find((x) => x.id === scopeId)?.name ?? "(deleted)"}`;
    const loc = l.find((x) => x.id === scopeId);
    return `Location: ${loc ? locLabel(loc) : "(deleted)"}`;
  };
  return { brands: b, sizeTiers: t, locations: l.map((x) => ({ id: x.id, label: locLabel(x) })), label };
}
