-- The new way of working (28 Dec 2026): a designer redraws the artwork in the company format, the customer approves it
-- variant by variant, and each approval makes a DG code and a production order that goes through five stages.
-- One row per variant from the moment it is sent to the designer. An order without rows keeps the old way.
CREATE TABLE IF NOT EXISTS "production_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
  "slot" integer NOT NULL,
  "art" text DEFAULT 'designing' NOT NULL,
  "designer_note" text DEFAULT '' NOT NULL,
  "routed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "routed_by" uuid REFERENCES "admin_users"("id") ON DELETE set null,
  "proof" integer,
  "proof_at" timestamp with time zone,
  "proof_by" uuid REFERENCES "admin_users"("id") ON DELETE set null,
  "customer_note" text,
  "approved_at" timestamp with time zone,
  "approved_by" uuid REFERENCES "admin_users"("id") ON DELETE set null,
  "po_year" text,
  "po_seq" integer,
  "po_date" date,
  "layers" jsonb,
  "stage" text,
  "stage_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "production_jobs_order_slot_uq" ON "production_jobs" ("order_id", "slot");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "production_jobs_po_uq" ON "production_jobs" ("po_year", "po_seq");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "production_jobs_stage_idx" ON "production_jobs" ("stage");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "production_jobs_art_idx" ON "production_jobs" ("art");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "job_steps" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "job_id" uuid NOT NULL REFERENCES "production_jobs"("id") ON DELETE cascade,
  "stage" text NOT NULL,
  "undone" boolean DEFAULT false NOT NULL,
  "note" text DEFAULT '' NOT NULL,
  "actor_id" uuid REFERENCES "admin_users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "job_steps_job_idx" ON "job_steps" ("job_id");
--> statement-breakpoint
-- customer: what the customer sent; proof: the designer's file; preview: pictures of the proof the customer looks at
ALTER TABLE "artwork_files" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'customer' NOT NULL;
--> statement-breakpoint
-- codes are now DG 1001, DG 1002, ... given when the customer approves; numbers already used are never given again
UPDATE "settings" SET "value" = jsonb_build_object('format', 'DG {number}', 'digits', 4,
  'next', greatest(1001, (SELECT coalesce(max("number"), 0) + 1 FROM "item_codes"))), "updated_at" = now()
WHERE "key" = 'item_codes';
