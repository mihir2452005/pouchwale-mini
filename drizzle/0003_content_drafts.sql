-- Staging: admin edits are saved as a draft, previewed on the shop, then published.
ALTER TABLE "content_sections" ADD COLUMN IF NOT EXISTS "draft" jsonb;
