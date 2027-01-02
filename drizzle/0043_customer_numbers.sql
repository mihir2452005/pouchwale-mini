-- Customer IDs become one continuous series, C-0001, C-0002, … (2 Jan 2027). The customers there are get theirs in the order they came.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "number" integer;
--> statement-breakpoint
UPDATE "customers" c SET "number" = s.n FROM (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS n FROM "customers") s WHERE s."id" = c."id" AND c."number" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customers_number_uq" ON "customers" ("number");
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "customers_number_seq" OWNED BY "customers"."number";
--> statement-breakpoint
SELECT setval('customers_number_seq', coalesce(max("number"), 0) + 1, false) FROM "customers";
--> statement-breakpoint
-- After the insert, not as the column's default: a customer who comes back is an insert that turns into an update, and a default would use up a number every time.
CREATE OR REPLACE FUNCTION "customers_take_number"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "customers" SET "number" = nextval('customers_number_seq') WHERE "id" = NEW."id";
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "customers_number" AFTER INSERT ON "customers" FOR EACH ROW WHEN (NEW."number" IS NULL) EXECUTE FUNCTION "customers_take_number"();
