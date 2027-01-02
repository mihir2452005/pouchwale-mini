-- Admin → Customer logs reads the newest entries of each of these by date.
CREATE INDEX IF NOT EXISTS "customer_otps_created_idx" ON "customer_otps" ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_sessions_created_idx" ON "customer_sessions" ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_events_created_idx" ON "order_events" ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_messages_created_idx" ON "order_messages" ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "journey_steps_named_idx" ON "journey_steps" ("first_at") WHERE "mobile" is not null;
