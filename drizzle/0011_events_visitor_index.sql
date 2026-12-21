CREATE INDEX IF NOT EXISTS "events_visitor_type_created_idx" ON "events" USING btree ("visitor_id","type","created_at");
