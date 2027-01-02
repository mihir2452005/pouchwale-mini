-- Sample kit requests have three statuses now: new, sent and cancelled (2 Jan 2027). One that was posted stays "sent".
UPDATE "leads" SET "status" = CASE WHEN "sent_at" IS NOT NULL THEN 'sent' WHEN "status" = 'contacted' THEN 'new' ELSE 'cancelled' END WHERE "status" IN ('contacted', 'closed');
