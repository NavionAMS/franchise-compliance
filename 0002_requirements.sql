CREATE TYPE "public"."requirement_scope" AS ENUM('FRANCHISE', 'BRAND', 'SIZE_TIER', 'LOCATION');--> statement-breakpoint
CREATE TABLE "brands" (
	"id" text PRIMARY KEY NOT NULL,
	"franchisor_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coverage_limits" (
	"id" text PRIMARY KEY NOT NULL,
	"coverage_requirement_id" text NOT NULL,
	"limit_name" text NOT NULL,
	"min_amount" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coverage_requirements" (
	"id" text PRIMARY KEY NOT NULL,
	"set_id" text NOT NULL,
	"coverage_type" text NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"statutory" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "endorsement_requirements" (
	"id" text PRIMARY KEY NOT NULL,
	"set_id" text NOT NULL,
	"coverage_type" text NOT NULL,
	"endorsement_type" text NOT NULL,
	"wording" text,
	"required" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "requirement_sets" (
	"id" text PRIMARY KEY NOT NULL,
	"franchisor_id" text NOT NULL,
	"scope_type" "requirement_scope" NOT NULL,
	"scope_id" text,
	"fdd_name" text,
	"fdd_date" date,
	"certificate_holder" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requirement_sets_scope_uq" UNIQUE NULLS NOT DISTINCT("franchisor_id","scope_type","scope_id")
);
--> statement-breakpoint
CREATE TABLE "size_tiers" (
	"id" text PRIMARY KEY NOT NULL,
	"franchisor_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "franchisees" ADD COLUMN "size_tier_id" text;--> statement-breakpoint
ALTER TABLE "locations" ADD COLUMN "brand_id" text;--> statement-breakpoint
ALTER TABLE "brands" ADD CONSTRAINT "brands_franchisor_id_franchisors_id_fk" FOREIGN KEY ("franchisor_id") REFERENCES "public"."franchisors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coverage_limits" ADD CONSTRAINT "coverage_limits_coverage_requirement_id_coverage_requirements_id_fk" FOREIGN KEY ("coverage_requirement_id") REFERENCES "public"."coverage_requirements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coverage_requirements" ADD CONSTRAINT "coverage_requirements_set_id_requirement_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."requirement_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "endorsement_requirements" ADD CONSTRAINT "endorsement_requirements_set_id_requirement_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."requirement_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_sets" ADD CONSTRAINT "requirement_sets_franchisor_id_franchisors_id_fk" FOREIGN KEY ("franchisor_id") REFERENCES "public"."franchisors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "size_tiers" ADD CONSTRAINT "size_tiers_franchisor_id_franchisors_id_fk" FOREIGN KEY ("franchisor_id") REFERENCES "public"."franchisors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "brands_franchisor_name_uq" ON "brands" USING btree ("franchisor_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "coverage_req_set_type_uq" ON "coverage_requirements" USING btree ("set_id","coverage_type");--> statement-breakpoint
CREATE UNIQUE INDEX "endorsement_req_uq" ON "endorsement_requirements" USING btree ("set_id","coverage_type","endorsement_type");--> statement-breakpoint
CREATE UNIQUE INDEX "size_tiers_franchisor_name_uq" ON "size_tiers" USING btree ("franchisor_id","name");--> statement-breakpoint
ALTER TABLE "franchisees" ADD CONSTRAINT "franchisees_size_tier_id_size_tiers_id_fk" FOREIGN KEY ("size_tier_id") REFERENCES "public"."size_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE no action ON UPDATE no action;