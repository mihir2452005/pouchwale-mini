-- The admin menu counts the work that is still open on every page. These keep that quick when years of finished orders pile up.
CREATE INDEX IF NOT EXISTS "orders_light_idx" ON "orders" ("id", "status", "payment_status", "po_number");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoices_status_idx" ON "invoices" ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoices_irn_wait_idx" ON "invoices" ("order_id") WHERE "status" = 'approved' AND "irn" IS NULL AND coalesce("final" -> 'buyer' ->> 'gstin', '') <> '';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoices_sent_idx" ON "invoices" ("kind", (coalesce("issued_at", "updated_at"))) WHERE "status" = 'approved' AND NOT ("status" = 'approved' AND "irn" IS NULL AND coalesce("final" -> 'buyer' ->> 'gstin', '') <> '');
