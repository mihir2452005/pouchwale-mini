-- Inside "Designing the pouch" of the customer journey (2 Jan 2027): one row for each pouch somebody designed, with the
-- screens they opened, the time and pauses on each, what was chosen and the price on screen (src/lib/design-look.ts).
CREATE TABLE IF NOT EXISTS "design_looks" (
  "id" bigserial PRIMARY KEY,
  "visitor_id" text NOT NULL,
  "look" text NOT NULL,
  "mobile" text,
  "device" text,
  "screen" integer NOT NULL,
  "added" boolean DEFAULT false NOT NULL,
  "data" jsonb NOT NULL,
  "first_at" timestamp with time zone NOT NULL,
  "last_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "design_looks_visitor_look_uq" ON "design_looks" ("visitor_id", "look");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "design_looks_mobile_idx" ON "design_looks" ("mobile", "last_at") WHERE "mobile" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "design_looks_first_idx" ON "design_looks" ("first_at");
