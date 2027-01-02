-- The moving pictures of the customer emails, each drawn once (src/server/email-picture.ts)
CREATE TABLE IF NOT EXISTS "email_pictures" (
	"id" text PRIMARY KEY NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
