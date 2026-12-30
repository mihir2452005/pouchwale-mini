-- E-invoices are registered with the government by the site itself (30 Dec 2026). `irn_tried_at`: the government's system
-- did not answer, so it is asked again. `irn_error`: what it said last.
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "irn_error" text;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "irn_tried_at" timestamp with time zone;
