// Creates the first brokerage admin on a new server (or another admin later).
// Usage, from the server's shell:
//   ADMIN_PASSWORD='a long password' npm run create-admin -- you@agency.com "Your Name"
// After that, invite everyone else from inside the app.
import "dotenv/config";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../src/db/schema";
import { auditLog, users } from "../src/db/schema";

async function main() {
  const [emailArg, ...nameParts] = process.argv.slice(2);
  const email = (emailArg ?? "").trim().toLowerCase();
  const name = nameParts.join(" ").trim();
  const password = process.env.ADMIN_PASSWORD ?? "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) {
    throw new Error('Usage: ADMIN_PASSWORD=\'...\' npm run create-admin -- you@agency.com "Your Name"');
  }
  if (password.length < 12) throw new Error("ADMIN_PASSWORD must be at least 12 characters.");

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool, { schema });
  try {
    if (await db.query.users.findFirst({ where: eq(users.email, email) })) throw new Error(`${email} already exists.`);
    const [u] = await db
      .insert(users)
      .values({ email, name, role: "BROKERAGE_ADMIN", passwordHash: await bcrypt.hash(password, 12) })
      .returning();
    await db.insert(auditLog).values({ actorId: null, franchisorId: null, action: "user.create_admin_cli", entityType: "User", entityId: u.id, details: { email } });
    console.log(`Created brokerage admin ${email}. Sign in, then invite everyone else from the app.`);
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
