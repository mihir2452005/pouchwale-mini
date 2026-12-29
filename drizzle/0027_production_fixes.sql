-- one try to order from the shop's cart: the same try again finds the order it already made
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "attempt" text;
--> statement-breakpoint
-- money sent back to the customer through Razorpay, in paise
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "refunded" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "payment_requests" ADD COLUMN IF NOT EXISTS "refunded" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "refunded" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- a payment request that paid for the order itself, not for something extra
ALTER TABLE "payment_requests" ADD COLUMN IF NOT EXISTS "for_order" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_mobile_idx" ON "orders" ("mobile");
--> statement-breakpoint
-- emails the mail server did not take, sent again by the 5-minute timer
CREATE TABLE IF NOT EXISTS "mail_outbox" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "message_id" uuid,
  "mail" jsonb NOT NULL,
  "tries" integer DEFAULT 1 NOT NULL,
  "next_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mail_outbox_next_idx" ON "mail_outbox" ("next_at");
