-- Visits counted on the shop customers use. Rows from before stay false: only the team's own visits to v1 were counted then.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "from_shop" boolean DEFAULT false NOT NULL;
