-- Customer logins become sessions stored here, so the team can end them (Admin → Customers → Sign out everywhere).
-- Orders remember whether their mobile was checked by OTP (demo orders are not), so unchecked numbers get no WhatsApp.
CREATE TABLE IF NOT EXISTS "customer_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mobile" text NOT NULL,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid REFERENCES "admin_users"("id") ON DELETE SET NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_sessions_mobile_idx" ON "customer_sessions" ("mobile");--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "phone_verified" boolean;
