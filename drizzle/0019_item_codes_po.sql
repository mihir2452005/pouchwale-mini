-- An item code for every variant of an order, counted on from order to order, and the PO the team makes for the order.
CREATE TABLE IF NOT EXISTS "item_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
	"slot" integer NOT NULL,
	"number" bigint NOT NULL,
	"code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "item_codes_order_slot_uq" ON "item_codes" ("order_id", "slot");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "item_codes_number_uq" ON "item_codes" ("number");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "item_codes_code_uq" ON "item_codes" ("code");--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "po_number" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "po_date" date;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "po_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "po_saved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "po_saved_by" uuid REFERENCES "admin_users"("id") ON DELETE set null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "orders_po_number_uq" ON "orders" (lower("po_number"));--> statement-breakpoint
UPDATE "roles" SET "permissions" = array_append("permissions", 'po.manage'), "updated_at" = now() WHERE "name" = 'Manager' AND NOT ('po.manage' = ANY("permissions"));
