// Database schema — Step 1 (foundation)
// Each franchisor is a tenant. Every record that belongs to a franchisor
// carries franchisorId so queries can always be filtered by tenant.
import { relations, sql } from "drizzle-orm";
import { bigint, boolean, date, index, jsonb, pgEnum, pgTable, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";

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

// Brands a franchisor operates. Each location can be assigned a brand.
export const brands = pgTable(
  "brands",
  {
    id: id(),
    franchisorId: text("franchisor_id").notNull().references(() => franchisors.id),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("brands_franchisor_name_uq").on(t.franchisorId, t.name)],
);

// Franchisee size categories a franchisor defines (e.g. "Single unit", "Multi-unit").
export const sizeTiers = pgTable(
  "size_tiers",
  {
    id: id(),
    franchisorId: text("franchisor_id").notNull().references(() => franchisors.id),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("size_tiers_franchisor_name_uq").on(t.franchisorId, t.name)],
);

export const franchisees = pgTable(
  "franchisees",
  {
    id: id(),
    franchisorId: text("franchisor_id").notNull().references(() => franchisors.id),
    legalName: text("legal_name").notNull(),
    contactEmail: text("contact_email").notNull(),
    sizeTierId: text("size_tier_id").references(() => sizeTiers.id),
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
    brandId: text("brand_id").references(() => brands.id),
    complianceCheckedAt: timestamp("compliance_checked_at", { withTimezone: true }),
    // Which specific rules applied at the last check (to notice changes).
    overridesSignature: text("overrides_signature"),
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

// ---------- Requirements (step 3) ----------

// Extra coverage lines a franchisor requires beyond the standard list (e.g.
// "Food Contamination"), with other names it may appear under on certificates.
export const coverageLines = pgTable(
  "coverage_lines",
  {
    id: id(),
    franchisorId: text("franchisor_id").notNull().references(() => franchisors.id),
    name: text("name").notNull(),
    aliases: text("aliases").array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("coverage_lines_franchisor_name_uq").on(t.franchisorId, t.name)],
);

export const scopeTypeEnum = pgEnum("requirement_scope", ["FRANCHISE", "BRAND", "SIZE_TIER", "LOCATION"]);

// A set of requirements. Each franchisor has one FRANCHISE set (applies to
// everyone) and any number of specific sets. For any coverage or endorsement
// a specific set lists, it replaces the franchise-wide rule.
export const requirementSets = pgTable(
  "requirement_sets",
  {
    id: id(),
    franchisorId: text("franchisor_id").notNull().references(() => franchisors.id),
    scopeType: scopeTypeEnum("scope_type").notNull(),
    // brand id, size tier id or location id; null for FRANCHISE
    scopeId: text("scope_id"),
    fddName: text("fdd_name"), // e.g. "2026 FDD, Item 8"
    fddDate: date("fdd_date"),
    certificateHolder: text("certificate_holder"), // required holder name/address
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("requirement_sets_scope_uq").on(t.franchisorId, t.scopeType, t.scopeId).nullsNotDistinct()],
);

// One required coverage in a set, e.g. General Liability.
export const coverageRequirements = pgTable(
  "coverage_requirements",
  {
    id: id(),
    setId: text("set_id").notNull().references(() => requirementSets.id, { onDelete: "cascade" }),
    coverageType: text("coverage_type").notNull(),
    // false = a specific set saying this coverage is NOT required there
    required: boolean("required").notNull().default(true),
    statutory: boolean("statutory").notNull().default(false), // e.g. workers comp statutory limits
    // Automobile liability: whether an umbrella/excess limit may count toward
    // these limits. (General liability always counts the umbrella.)
    umbrellaCounts: boolean("umbrella_counts").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("coverage_req_set_type_uq").on(t.setId, t.coverageType)],
);

// Minimum limits for a required coverage, e.g. "Each occurrence" $1,000,000.
export const coverageLimits = pgTable("coverage_limits", {
  id: id(),
  coverageRequirementId: text("coverage_requirement_id")
    .notNull()
    .references(() => coverageRequirements.id, { onDelete: "cascade" }),
  limitName: text("limit_name").notNull(),
  minAmount: bigint("min_amount", { mode: "number" }).notNull(), // whole dollars
});

// A required endorsement, e.g. Additional Insured on General Liability.
export const endorsementRequirements = pgTable(
  "endorsement_requirements",
  {
    id: id(),
    setId: text("set_id").notNull().references(() => requirementSets.id, { onDelete: "cascade" }),
    coverageType: text("coverage_type").notNull(),
    endorsementType: text("endorsement_type").notNull(),
    wording: text("wording"), // e.g. who must be named as additional insured
    required: boolean("required").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("endorsement_req_uq").on(t.setId, t.coverageType, t.endorsementType)],
);

export const requirementSetRelations = relations(requirementSets, ({ many }) => ({
  coverages: many(coverageRequirements),
  endorsements: many(endorsementRequirements),
}));

export const coverageRequirementRelations = relations(coverageRequirements, ({ one, many }) => ({
  set: one(requirementSets, { fields: [coverageRequirements.setId], references: [requirementSets.id] }),
  limits: many(coverageLimits),
}));

export const coverageLimitRelations = relations(coverageLimits, ({ one }) => ({
  coverage: one(coverageRequirements, {
    fields: [coverageLimits.coverageRequirementId],
    references: [coverageRequirements.id],
  }),
}));

export const endorsementRequirementRelations = relations(endorsementRequirements, ({ one }) => ({
  set: one(requirementSets, { fields: [endorsementRequirements.setId], references: [requirementSets.id] }),
}));

export const franchisorRelations = relations(franchisors, ({ many }) => ({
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

// ---------- Certificate uploads and reading (step 4) ----------

export const submissionStatusEnum = pgEnum("submission_status", [
  "READING", // uploaded, being read
  "NEEDS_REVIEW", // some readings uncertain, or the documents couldn't be read: franchisor decides
  "READY", // all readings accepted (automatically or by the franchisor)
  "REUPLOAD_REQUESTED", // franchisor asked the franchisee for a clearer or correct copy
]);

// One upload by a franchisee: a certificate plus any endorsements.
export const submissions = pgTable(
  "submissions",
  {
    id: id(),
    franchisorId: text("franchisor_id").notNull().references(() => franchisors.id),
    franchiseeId: text("franchisee_id").notNull().references(() => franchisees.id),
    uploadedById: text("uploaded_by_id").notNull().references(() => users.id),
    status: submissionStatusEnum("status").notNull().default("READING"),
    readError: text("read_error"), // set when the documents couldn't be read at all
    reviewedById: text("reviewed_by_id").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reuploadReason: text("reupload_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("submissions_franchisor_status_idx").on(t.franchisorId, t.status),
    index("submissions_franchisee_idx").on(t.franchiseeId),
  ],
);

// Which locations a submission covers.
export const submissionLocations = pgTable(
  "submission_locations",
  {
    submissionId: text("submission_id").notNull().references(() => submissions.id, { onDelete: "cascade" }),
    locationId: text("location_id").notNull().references(() => locations.id),
  },
  (t) => [uniqueIndex("submission_locations_pk").on(t.submissionId, t.locationId)],
);

export const documentKindEnum = pgEnum("document_kind", ["CERTIFICATE", "ENDORSEMENT"]);

// An uploaded file. The file itself is stored encrypted outside the database.
export const documents = pgTable(
  "documents",
  {
    id: id(),
    submissionId: text("submission_id").notNull().references(() => submissions.id, { onDelete: "cascade" }),
    franchisorId: text("franchisor_id").notNull().references(() => franchisors.id),
    kind: documentKindEnum("kind").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull(),
    // What the reader found: fields with values and confidence (see src/lib/reading).
    extraction: jsonb("extraction"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("documents_submission_idx").on(t.submissionId)],
);

export const submissionRelations = relations(submissions, ({ many, one }) => ({
  documents: many(documents),
  locations: many(submissionLocations),
  franchisee: one(franchisees, { fields: [submissions.franchiseeId], references: [franchisees.id] }),
}));

export const submissionLocationRelations = relations(submissionLocations, ({ one }) => ({
  submission: one(submissions, { fields: [submissionLocations.submissionId], references: [submissions.id] }),
  location: one(locations, { fields: [submissionLocations.locationId], references: [locations.id] }),
}));

export const documentRelations = relations(documents, ({ one }) => ({
  submission: one(submissions, { fields: [documents.submissionId], references: [submissions.id] }),
}));

// ---------- Compliance (step 5) ----------

export const deficiencyStatusEnum = pgEnum("deficiency_status", [
  "OPEN", // found by the system; sent to franchisor and franchisee
  "APPROVED", // franchisor confirmed it (possibly with edited wording)
  "DISMISSED", // franchisor decided it doesn't apply; hidden from the franchisee
  "RESOLVED", // no longer found (fixed by a new upload or a requirement change)
]);

// One problem found at one location. Re-checks update these rows rather than
// creating new ones, matched by fingerprint (location + kind + item + requirement).
export const deficiencies = pgTable(
  "deficiencies",
  {
    id: id(),
    franchisorId: text("franchisor_id").notNull().references(() => franchisors.id),
    franchiseeId: text("franchisee_id").notNull().references(() => franchisees.id),
    locationId: text("location_id").notNull().references(() => locations.id),
    fingerprint: text("fingerprint").notNull(),
    code: text("code").notNull(),
    item: text("item").notNull(),
    required: text("required").notNull(),
    found: text("found").notNull(),
    message: text("message").notNull(), // the system's wording
    franchisorMessage: text("franchisor_message"), // the franchisor's edited wording, if any
    status: deficiencyStatusEnum("status").notNull().default("OPEN"),
    dismissReason: text("dismiss_reason"),
    decidedById: text("decided_by_id").references(() => users.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("deficiencies_live_fingerprint_uq").on(t.fingerprint).where(sql`${t.status} <> 'RESOLVED'`),
    index("deficiencies_franchisee_idx").on(t.franchiseeId, t.status),
    index("deficiencies_franchisor_idx").on(t.franchisorId, t.status),
  ],
);

// ---------- Email (step 6) ----------

export const emailStatusEnum = pgEnum("email_status", ["PENDING", "SENT", "FAILED"]);

// Outbox: every email is written here first, then sent. Nothing is lost if
// sending fails, and everything sent can be looked up later.
export const emails = pgTable(
  "emails",
  {
    id: id(),
    kind: text("kind").notNull(), // e.g. "expiration_reminder"
    toAddress: text("to_address").notNull(),
    subject: text("subject").notNull(),
    text: text("text").notNull(),
    html: text("html").notNull(),
    franchisorId: text("franchisor_id").references(() => franchisors.id),
    franchiseeId: text("franchisee_id").references(() => franchisees.id),
    // Same key = same email; it is only ever created once.
    dedupeKey: text("dedupe_key"),
    status: emailStatusEnum("status").notNull().default("PENDING"),
    sendAfter: timestamp("send_after", { withTimezone: true }).notNull().defaultNow(),
    attempts: bigint("attempts", { mode: "number" }).notNull().default(0),
    lastError: text("last_error"),
    createdAt: createdAt(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("emails_dedupe_uq").on(t.dedupeKey),
    index("emails_pending_idx").on(t.status, t.sendAfter),
    index("emails_franchisor_idx").on(t.franchisorId, t.createdAt),
  ],
);

// Expiration reminders and lapse notices already sent, so each goes out once.
export const reminderLog = pgTable(
  "reminder_log",
  {
    id: id(),
    franchiseeId: text("franchisee_id").notNull().references(() => franchisees.id),
    coverageType: text("coverage_type").notNull(),
    policyNumber: text("policy_number").notNull(),
    expirationDate: date("expiration_date").notNull(),
    stage: text("stage").notNull(), // "90", "60", "30", "10", "0" or "lapse"
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reminder_log_uq").on(t.franchiseeId, t.coverageType, t.policyNumber, t.expirationDate, t.stage)],
);

export const auditLogRelations = relations(auditLog, ({ one }) => ({
  actor: one(users, { fields: [auditLog.actorId], references: [users.id] }),
}));
