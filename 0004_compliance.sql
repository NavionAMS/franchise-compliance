CREATE TYPE "public"."deficiency_status" AS ENUM('OPEN', 'APPROVED', 'DISMISSED', 'RESOLVED');--> statement-breakpoint
CREATE TABLE "deficiencies" (
	"id" text PRIMARY KEY NOT NULL,
	"franchisor_id" text NOT NULL,
	"franchisee_id" text NOT NULL,
	"location_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"code" text NOT NULL,
	"item" text NOT NULL,
	"required" text NOT NULL,
	"found" text NOT NULL,
	"message" text NOT NULL,
	"franchisor_message" text,
	"status" "deficiency_status" DEFAULT 'OPEN' NOT NULL,
	"dismiss_reason" text,
	"decided_by_id" text,
	"decided_at" timestamp with time zone,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "compliance_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deficiencies" ADD CONSTRAINT "deficiencies_franchisor_id_franchisors_id_fk" FOREIGN KEY ("franchisor_id") REFERENCES "public"."franchisors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deficiencies" ADD CONSTRAINT "deficiencies_franchisee_id_franchisees_id_fk" FOREIGN KEY ("franchisee_id") REFERENCES "public"."franchisees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deficiencies" ADD CONSTRAINT "deficiencies_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deficiencies" ADD CONSTRAINT "deficiencies_decided_by_id_users_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "deficiencies_live_fingerprint_uq" ON "deficiencies" USING btree ("fingerprint") WHERE "deficiencies"."status" <> 'RESOLVED';--> statement-breakpoint
CREATE INDEX "deficiencies_franchisee_idx" ON "deficiencies" USING btree ("franchisee_id","status");--> statement-breakpoint
CREATE INDEX "deficiencies_franchisor_idx" ON "deficiencies" USING btree ("franchisor_id","status");