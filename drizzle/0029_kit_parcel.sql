-- The parcel of a sample kit that was posted: courier, AWB number and when it was marked sent.
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "courier" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "awb" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "sent_at" timestamp with time zone;
