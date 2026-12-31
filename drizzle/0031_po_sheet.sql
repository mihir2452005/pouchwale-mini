-- The production order PDF: the values set by hand on one PO, beside the ones filled in by itself.
ALTER TABLE "production_jobs" ADD COLUMN IF NOT EXISTS "sheet" jsonb;--> statement-breakpoint
-- The layers the owner named, only where no material was filled in yet: what someone typed stays.
UPDATE "settings" SET "value" = jsonb_set("value", '{layers,matte}', '[{"material":"Matt BOPP","micron":20},{"material":"White METPET","micron":23},{"material":"Natural LowSIT LDPE","micron":50}]')
WHERE "key" = 'production' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("value"->'layers'->'matte') l WHERE coalesce(l->>'material', '') <> '');--> statement-breakpoint
UPDATE "settings" SET "value" = jsonb_set("value", '{layers,gloss}', '[{"material":"PET","micron":12},{"material":"White METPET","micron":23},{"material":"Natural LowSIT LDPE","micron":50}]')
WHERE "key" = 'production' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("value"->'layers'->'gloss') l WHERE coalesce(l->>'material', '') <> '');
