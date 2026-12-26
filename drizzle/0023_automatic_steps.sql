-- The automatic steps of an order: when each is planned (set when the artwork is approved), and since when it is on hold.
-- Orders approved before this have no plan and stay by hand.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "auto_production_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "auto_quality_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "auto_dispatch_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "auto_held_at" timestamp with time zone;
