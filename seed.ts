// Dummy data for development and testing. Never run against production.
import "dotenv/config";
import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../src/db/schema";
import { franchisees, franchisors, users } from "../src/db/schema";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema });

async function main() {
  // Dummy users with a shared password must never reach a real server.
  if (process.env.NODE_ENV === "production" || process.env.ALLOW_SEED !== "true") {
    throw new Error("Seeding is for local development only. Set ALLOW_SEED=true in your local .env to use it.");
  }
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error("Set SEED_PASSWORD in .env");
  const passwordHash = await bcrypt.hash(password, 12);

  // Two fictional franchisors, to check that one cannot see the other's data.
  const alpha = await upsertFranchisor("Demo Alpha Franchising", "demo-alpha");
  const beta = await upsertFranchisor("Demo Beta Brands", "demo-beta");

  const alphaUnit = await upsertFranchisee(alpha.id, "Alpha Unit 101 LLC", "owner101@example.com");
  await upsertFranchisee(alpha.id, "Alpha Unit 102 LLC", "owner102@example.com");
  await upsertFranchisee(beta.id, "Beta Store 7 Inc", "owner7@example.com");

  const seedUsers: (typeof users.$inferInsert)[] = [
    { email: "admin@example.com", name: "Brokerage Admin", role: "BROKERAGE_ADMIN", passwordHash },
    { email: "alpha@example.com", name: "Alpha Compliance", role: "FRANCHISOR", franchisorId: alpha.id, passwordHash },
    { email: "beta@example.com", name: "Beta Compliance", role: "FRANCHISOR", franchisorId: beta.id, passwordHash },
    { email: "owner101@example.com", name: "Unit 101 Owner", role: "FRANCHISEE", franchisorId: alpha.id, franchiseeId: alphaUnit.id, passwordHash },
  ];
  await db.insert(users).values(seedUsers).onConflictDoNothing({ target: users.email });

  console.log("Seeded. Sign in with any of:", seedUsers.map((u) => u.email).join(", "));
}

async function upsertFranchisor(name: string, slug: string) {
  await db.insert(franchisors).values({ name, slug }).onConflictDoNothing({ target: franchisors.slug });
  const row = await db.query.franchisors.findFirst({ where: eq(franchisors.slug, slug) });
  return row!;
}

async function upsertFranchisee(franchisorId: string, legalName: string, contactEmail: string) {
  const existing = await db.query.franchisees.findFirst({
    where: and(eq(franchisees.franchisorId, franchisorId), eq(franchisees.legalName, legalName)),
  });
  if (existing) return existing;
  const [row] = await db.insert(franchisees).values({ franchisorId, legalName, contactEmail }).returning();
  return row;
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => pool.end());
