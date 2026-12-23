-- Every OTP asked for on the shop, for the customer's history in Admin → Customers. The code itself is never stored.
CREATE TABLE IF NOT EXISTS "customer_otps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mobile" text NOT NULL,
	"purpose" text,
	"result" text NOT NULL,
	"provider" text,
	"tx_hash" text,
	"wrong_tries" integer DEFAULT 0 NOT NULL,
	"verified_at" timestamp with time zone,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_otps_mobile_idx" ON "customer_otps" ("mobile","created_at");
