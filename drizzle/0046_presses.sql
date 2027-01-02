-- Every press of a button in the shop, for Admin > Where customers stop (src/lib/slide-map.ts)
CREATE TABLE IF NOT EXISTS "presses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"visitor_id" text NOT NULL,
	"press" text NOT NULL,
	"mobile" text,
	"device" text,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "presses_visitor_press_at_uq" ON "presses" ("visitor_id","press","at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "presses_at_idx" ON "presses" ("at");
