-- The sample kit is free, its shipping is paid online. payment_status is null for requests with nothing to pay.
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "payment_status" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "amount" integer;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "razorpay_order_id" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "razorpay_payment_id" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "paid_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "leads_razorpay_order_uq" ON "leads" ("razorpay_order_id");
