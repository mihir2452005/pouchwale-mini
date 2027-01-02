-- The customer journey (2 Jan 2027): which steps of the shop somebody opened, when, and the seconds they used each.
-- A visitor is the random number of their browser. visitor_links says whose browser it is, once a mobile was given.
CREATE TABLE IF NOT EXISTS "journey_steps" (
  "id" bigserial PRIMARY KEY,
  "visitor_id" text NOT NULL,
  "visit_at" timestamp with time zone NOT NULL,
  "step" text NOT NULL,
  "mobile" text,
  "device" text,
  "ms" integer DEFAULT 0 NOT NULL,
  "first_at" timestamp with time zone NOT NULL,
  "last_at" timestamp with time zone NOT NULL,
  "counted_to" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "journey_steps_visit_step_uq" ON "journey_steps" ("visitor_id", "visit_at", "step");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "journey_steps_mobile_idx" ON "journey_steps" ("mobile", "first_at") WHERE "mobile" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "journey_steps_last_idx" ON "journey_steps" ("last_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "visitor_links" (
  "visitor_id" text PRIMARY KEY,
  "mobile" text NOT NULL,
  "linked_at" timestamp with time zone DEFAULT now() NOT NULL
);
