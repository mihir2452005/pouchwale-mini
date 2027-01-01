-- Orders with a GSTIN: the accountant makes the invoice in the company's own accounts and uploads its PDF (1 Jan 2027).
-- `own`: such an invoice or credit note. It has the company's number, not one from the site's own row of numbers.
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "own" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "invoice_files" (
  "invoice_id" uuid PRIMARY KEY REFERENCES "invoices"("id") ON DELETE restrict,
  "size" integer NOT NULL,
  "sha256" text NOT NULL,
  "data" bytea NOT NULL,
  "uploaded_by" uuid REFERENCES "admin_users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoices" DROP CONSTRAINT IF EXISTS "invoices_approved_complete";
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_approved_complete" CHECK ("status" <> 'approved' OR ("number" IS NOT NULL AND "fy" IS NOT NULL AND ("seq" IS NOT NULL OR "own") AND "final" IS NOT NULL AND "issued_at" IS NOT NULL));
--> statement-breakpoint
-- as before; only the number and date of an uploaded document can be corrected, when they were typed wrong
CREATE OR REPLACE FUNCTION invoices_locked() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'approved' THEN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'invoice % is approved and cannot be deleted', OLD.number; END IF;
    IF (NEW.kind, NEW.order_id, NEW.invoice_id, NEW.status, NEW.own, NEW.final, NEW.seq, NEW.taxable, NEW.cgst, NEW.sgst, NEW.igst, NEW.total)
      IS DISTINCT FROM (OLD.kind, OLD.order_id, OLD.invoice_id, OLD.status, OLD.own, OLD.final, OLD.seq, OLD.taxable, OLD.cgst, OLD.sgst, OLD.igst, OLD.total)
      OR (NOT OLD.own AND (NEW.fy, NEW.number, NEW.issued_at) IS DISTINCT FROM (OLD.fy, OLD.number, OLD.issued_at))
    THEN RAISE EXCEPTION 'invoice % is approved and cannot be changed', OLD.number; END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DROP INDEX IF EXISTS "invoices_irn_wait_idx";
--> statement-breakpoint
CREATE INDEX "invoices_irn_wait_idx" ON "invoices" ("order_id") WHERE "status" = 'approved' AND NOT "own" AND "irn" IS NULL AND coalesce("final" -> 'buyer' ->> 'gstin', '') <> '';
--> statement-breakpoint
DROP INDEX IF EXISTS "invoices_sent_idx";
--> statement-breakpoint
CREATE INDEX "invoices_sent_idx" ON "invoices" ("kind", (coalesce("issued_at", "updated_at"))) WHERE "status" = 'approved' AND NOT ("status" = 'approved' AND NOT "own" AND "irn" IS NULL AND coalesce("final" -> 'buyer' ->> 'gstin', '') <> '');
