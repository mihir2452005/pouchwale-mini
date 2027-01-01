-- Admin, Payments: the newest payments first, and their total, without reading every order whole.
CREATE INDEX IF NOT EXISTS "orders_payments_idx" ON "orders" ((coalesce("paid_at", "placed_at")), "code", "id", "payment_status", "total", "refunded", "paid_at", "placed_at") WHERE "razorpay_order_id" IS NOT NULL;
