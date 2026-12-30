-- E-invoices (30 Dec 2026): the number (IRN) and signed QR code the accountant gets from the government for invoices and
-- credit notes to customers with a GSTIN, and the e-way bill number. Added after approval, so outside invoices_locked().
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "irn" text;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "irn_ack" text;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "irn_ack_at" text;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "irn_qr" text;
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "eway_bill" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_irn_uq" ON "invoices" ("irn");
