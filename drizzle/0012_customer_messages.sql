-- Customer updates (Admin → Customer updates): the WhatsApp opt-in at checkout, and a log of every update sent.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "whatsapp_updates" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "customer_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid,
	"channel" text DEFAULT 'whatsapp' NOT NULL,
	"event" text NOT NULL,
	"to" text NOT NULL,
	"template" text DEFAULT '' NOT NULL,
	"params" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text NOT NULL,
	"provider_id" text,
	"error" text,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_messages_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "customer_messages_actor_id_admin_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_messages_order_idx" ON "customer_messages" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_messages_created_idx" ON "customer_messages" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customer_messages_provider_uq" ON "customer_messages" USING btree ("provider_id");
