-- The dispatch timer can be stopped and changed by the team (31 Dec 2026). `timer_stopped_at`: stopped since then.
-- `timer_paused_days`: working days it stood still so far. `due_edited`: the dispatch date was picked by hand.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "timer_stopped_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "timer_paused_days" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "due_edited" boolean DEFAULT false NOT NULL;
