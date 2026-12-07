// Database schema — Step 1 (foundation)
// Each franchisor is a tenant. Every record that belongs to a franchisor
// carries franchisorId so queries can always be filtered by tenant.
import { relations } from "drizzle-orm";
import { boolean, index, jsonb, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";

const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date());

export const roleEnum = pgEnum("role", [
  "BROKERAGE_ADMIN", // our staff: set up franchisors, oversee the system
  "FRANCHISOR", // franchisor users: requirements, reviews, deficiencies
  "FRANCHISEE", // franchisee users: upload certificates and endorsements
]);

export const franchisors = pgTable("franchisors", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(), // used later for branded portal addresses
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const franchisees = pgTable(
  "franchisees",
  {
    id: id(),
    franchisorId: text("franchisor_id").notNull().references(() => franchisors.id),
    legalName: text("legal_name").notNull(),
    contactEmail: text("contact_email").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("franchisees_franchisor_idx").on(t.franchisorId)],
);

export const locations = pgTable(
  "locations",
  {
    id: id(),
    franchisorId: text("franchisor_id").notNull().references(() => franchisors.id),
    franchiseeId: text("franchisee_id").notNull().references(() => franchisees.id),
    unitNumber: text("unit_number"),
    address: text("address").notNull(),
    openDate: timestamp("open_date", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("locations_franchisor_idx").on(t.franchisorId),
    index("locations_franchisee_idx").on(t.franchiseeId),
  ],
);

export const users = pgTable(
  "users",
  {
    id: id(),
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: roleEnum("role").notNull(),
    // Set for FRANCHISOR and FRANCHISEE users; null for BROKERAGE_ADMIN
    franchisorId: text("franchisor_id").references(() => franchisors.id),
    // Set for FRANCHISEE users only
    franchiseeId: text("franchisee_id").references(() => franchisees.id),
    active: boolean("active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("users_franchisor_idx").on(t.franchisorId)],
);

// Every change to requirements, certificates, deficiencies, users, etc.
// is written here. Rows are never updated or deleted.
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    actorId: text("actor_id").references(() => users.id),
    franchisorId: text("franchisor_id").references(() => franchisors.id),
    action: text("action").notNull(), // e.g. "user.login", "franchisor.create"
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    details: jsonb("details"),
  },
  (t) => [
    index("audit_franchisor_at_idx").on(t.franchisorId, t.at),
    index("audit_entity_idx").on(t.entityType, t.entityId),
  ],
);

// A pending invitation. The invitee follows a one-time link to set a password,
// which creates their user. Only a hash of the link's token is stored.
export const invites = pgTable(
  "invites",
  {
    id: id(),
    tokenHash: text("token_hash").notNull().unique(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    role: roleEnum("role").notNull(),
    franchisorId: text("franchisor_id").references(() => franchisors.id),
    franchiseeId: text("franchisee_id").references(() => franchisees.id),
    invitedById: text("invited_by_id").notNull().references(() => users.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("invites_franchisor_idx").on(t.franchisorId), index("invites_email_idx").on(t.email)],
);

export const franchisorRelations =relations(franchisors, ({ many }) => ({
  franchisees: many(franchisees),
  users: many(users),
}));

export const franchiseeRelations = relations(franchisees, ({ one, many }) => ({
  franchisor: one(franchisors, { fields: [franchisees.franchisorId], references: [franchisors.id] }),
  locations: many(locations),
  users: many(users),
}));

export const locationRelations = relations(locations, ({ one }) => ({
  franchisee: one(franchisees, { fields: [locations.franchiseeId], references: [franchisees.id] }),
}));

export const userRelations = relations(users, ({ one }) => ({
  franchisor: one(franchisors, { fields: [users.franchisorId], references: [franchisors.id] }),
  franchisee: one(franchisees, { fields: [users.franchiseeId], references: [franchisees.id] }),
}));

export const auditLogRelations = relations(auditLog, ({ one }) => ({
  actor: one(users, { fields: [auditLog.actorId], references: [users.id] }),
}));
