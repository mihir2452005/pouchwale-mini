ALTER TABLE "leads" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "pincode" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "product" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "phone_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "city" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "gstin" text;--> statement-breakpoint
UPDATE "roles" SET "name" = 'Prices', "description" = 'The price list only. No customer data.', "permissions" = '{catalog.edit}', "updated_at" = now() WHERE "name" = 'Content editor';--> statement-breakpoint
UPDATE "roles" SET "permissions" = array_remove(array_remove("permissions", 'content.edit'), 'media.manage'), "updated_at" = now();--> statement-breakpoint
UPDATE "roles" SET "description" = 'Orders, customers and sample kit requests, with Excel downloads.' WHERE "name" = 'Sales';
