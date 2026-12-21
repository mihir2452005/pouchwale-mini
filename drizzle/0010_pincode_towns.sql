ALTER TABLE "pincodes" ADD COLUMN IF NOT EXISTS "town" text;
--> statement-breakpoint
ALTER TABLE "pincodes" ADD COLUMN IF NOT EXISTS "urban" boolean;
