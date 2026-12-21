-- The order confirmation email: where it goes (optional at checkout).
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "email" text;
