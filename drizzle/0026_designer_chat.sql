-- who designs an order, and what each side of its chat has read and was emailed about
CREATE TABLE IF NOT EXISTS "order_chats" (
  "order_id" uuid PRIMARY KEY NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
  "designer_id" uuid REFERENCES "admin_users"("id") ON DELETE set null,
  "assigned_by" uuid REFERENCES "admin_users"("id") ON DELETE set null,
  "assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
  "customer_read" bigint DEFAULT 0 NOT NULL,
  "designer_read" bigint DEFAULT 0 NOT NULL,
  "customer_mailed" bigint DEFAULT 0 NOT NULL,
  "customer_mailed_at" timestamp with time zone,
  "designer_mailed" bigint DEFAULT 0 NOT NULL,
  "designer_mailed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_chats_designer_idx" ON "order_chats" ("designer_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "order_messages" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "order_id" uuid NOT NULL REFERENCES "order_chats"("order_id") ON DELETE restrict,
  "from_customer" boolean NOT NULL,
  "admin_id" uuid REFERENCES "admin_users"("id") ON DELETE set null,
  "author" text NOT NULL,
  "body" text NOT NULL,
  "client_key" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_messages_order_idx" ON "order_messages" ("order_id", "id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "order_messages_key_uq" ON "order_messages" ("order_id", "client_key");
--> statement-breakpoint
-- messages are kept for good: no delete and no change, whoever asks. Only the link to a removed admin login is cleared
-- (the name stays in "author")
CREATE OR REPLACE FUNCTION "keep_order_messages"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."admin_id" IS NULL
    AND (to_jsonb(NEW) - 'admin_id') = (to_jsonb(OLD) - 'admin_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'chat messages can not be deleted or changed';
END $$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "order_messages_keep" BEFORE UPDATE OR DELETE ON "order_messages" FOR EACH ROW EXECUTE FUNCTION "keep_order_messages"();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "order_messages_keep_all" BEFORE TRUNCATE ON "order_messages" FOR EACH STATEMENT EXECUTE FUNCTION "keep_order_messages"();
