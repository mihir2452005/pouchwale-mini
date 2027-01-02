-- Order numbers become one continuous series, ORD-0001, ORD-0002, … (2 Jan 2027). The orders there are get theirs in the
-- order they were placed, and keep the random PWM number they had, so an old link, email or browser still finds them.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "old_code" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "orders_old_code_uq" ON "orders" ("old_code");
--> statement-breakpoint
UPDATE "orders" o SET "old_code" = o."code", "code" = 'ORD-' || lpad(s.n::text, greatest(4, length(s.n::text)), '0')
FROM (SELECT "id", row_number() OVER (ORDER BY "placed_at", "id") AS n FROM "orders") s WHERE s."id" = o."id" AND o."old_code" IS NULL AND o."code" LIKE 'PWM-%';
