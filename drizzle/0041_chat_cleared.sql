-- The customer's chat starts after this message: older ones are no longer shown to them. Nothing is deleted (see 0026);
-- the team still sees every message.
ALTER TABLE "order_chats" ADD COLUMN IF NOT EXISTS "customer_from" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- the two messages in the chat of ORD-0034, taken out of "Ask us" at the owner's request (2 Jan 2027)
UPDATE "order_chats" c SET "customer_from" = x.id, "customer_read" = greatest(c."customer_read", x.id), "customer_mailed" = greatest(c."customer_mailed", x.id)
FROM (
  SELECT m."order_id", max(m."id") AS id FROM "order_messages" m JOIN "orders" o ON o."id" = m."order_id"
  WHERE o."code" = 'ORD-0034' AND m."created_at" >= '2027-01-02T11:00:00Z' AND m."created_at" < '2027-01-02T12:00:00Z' GROUP BY m."order_id"
) x WHERE x."order_id" = c."order_id";
