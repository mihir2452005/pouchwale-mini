-- WhatsApp updates go out through the WhatsApp bot: what is waiting to be handed to it, how often that was tried, and when to try again.
ALTER TABLE "customer_messages" ADD COLUMN IF NOT EXISTS "bot_body" jsonb;--> statement-breakpoint
ALTER TABLE "customer_messages" ADD COLUMN IF NOT EXISTS "tries" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "customer_messages" ADD COLUMN IF NOT EXISTS "next_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_messages_next_idx" ON "customer_messages" ("next_at") WHERE "next_at" IS NOT NULL;
