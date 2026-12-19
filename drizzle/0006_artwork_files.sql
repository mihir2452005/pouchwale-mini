ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "artwork_feedback" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "artwork_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"submission" integer,
	"name" text NOT NULL,
	"mime" text NOT NULL,
	"size" bigint NOT NULL,
	"parts" integer NOT NULL,
	"complete" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "artwork_chunks" (
	"file_id" uuid NOT NULL,
	"part" integer NOT NULL,
	"data" bytea NOT NULL,
	CONSTRAINT "artwork_chunks_file_id_part_pk" PRIMARY KEY("file_id","part")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "artwork_files" ADD CONSTRAINT "artwork_files_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "artwork_chunks" ADD CONSTRAINT "artwork_chunks_file_id_artwork_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."artwork_files"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "artwork_files_order_idx" ON "artwork_files" USING btree ("order_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "artwork_files_created_idx" ON "artwork_files" USING btree ("created_at");
