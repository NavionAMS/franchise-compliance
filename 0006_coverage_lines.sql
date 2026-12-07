CREATE TABLE "coverage_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"franchisor_id" text NOT NULL,
	"name" text NOT NULL,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "coverage_lines" ADD CONSTRAINT "coverage_lines_franchisor_id_franchisors_id_fk" FOREIGN KEY ("franchisor_id") REFERENCES "public"."franchisors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "coverage_lines_franchisor_name_uq" ON "coverage_lines" USING btree ("franchisor_id","name");