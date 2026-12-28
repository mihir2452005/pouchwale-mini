-- GST invoices and credit notes (28 Dec 2026). A draft has no number; the accountant's approval gives it the next one of
-- the financial year. An order with an invoice can't be deleted (restrict): the books must stay complete.
CREATE TABLE IF NOT EXISTS "invoices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "kind" text DEFAULT 'invoice' NOT NULL,
  "order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE restrict,
  "invoice_id" uuid REFERENCES "invoices"("id") ON DELETE restrict,
  "status" text DEFAULT 'draft' NOT NULL,
  "closed" boolean DEFAULT false NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "draft" jsonb,
  "source" text,
  "final" jsonb,
  "fy" text,
  "seq" integer,
  "number" text,
  "issued_at" timestamp with time zone,
  "taxable" integer DEFAULT 0 NOT NULL,
  "cgst" integer DEFAULT 0 NOT NULL,
  "sgst" integer DEFAULT 0 NOT NULL,
  "igst" integer DEFAULT 0 NOT NULL,
  "total" integer DEFAULT 0 NOT NULL,
  "back_note" text,
  "approved_by" uuid REFERENCES "admin_users"("id") ON DELETE set null,
  "approved_by_name" text,
  "emailed_at" timestamp with time zone,
  "email_error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "invoices_approved_complete" CHECK ("status" <> 'approved' OR ("number" IS NOT NULL AND "fy" IS NOT NULL AND "seq" IS NOT NULL AND "final" IS NOT NULL AND "issued_at" IS NOT NULL))
);
--> statement-breakpoint
-- one invoice per order; a new one is possible only after credit notes have taken the first one back in full
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_order_open_uq" ON "invoices" ("order_id") WHERE "kind" = 'invoice' AND NOT "closed";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_seq_uq" ON "invoices" ("kind", "fy", "seq");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_number_uq" ON "invoices" ("number");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoices_order_idx" ON "invoices" ("order_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoices_issued_idx" ON "invoices" ("issued_at");
--> statement-breakpoint
-- an approved invoice never changes and is never deleted, whatever the program does
CREATE OR REPLACE FUNCTION invoices_locked() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'approved' THEN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'invoice % is approved and cannot be deleted', OLD.number; END IF;
    IF (NEW.kind, NEW.order_id, NEW.invoice_id, NEW.status, NEW.final, NEW.fy, NEW.seq, NEW.number, NEW.issued_at, NEW.taxable, NEW.cgst, NEW.sgst, NEW.igst, NEW.total)
      IS DISTINCT FROM (OLD.kind, OLD.order_id, OLD.invoice_id, OLD.status, OLD.final, OLD.fy, OLD.seq, OLD.number, OLD.issued_at, OLD.taxable, OLD.cgst, OLD.sgst, OLD.igst, OLD.total)
    THEN RAISE EXCEPTION 'invoice % is approved and cannot be changed', OLD.number; END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "invoices_locked" ON "invoices";
--> statement-breakpoint
CREATE TRIGGER "invoices_locked" BEFORE UPDATE OR DELETE ON "invoices" FOR EACH ROW EXECUTE FUNCTION invoices_locked();
