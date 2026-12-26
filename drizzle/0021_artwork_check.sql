-- What the safety check found in a customer's artwork file (see src/lib/artwork-risks.ts): null = not checked yet, empty = nothing.
ALTER TABLE "artwork_files" ADD COLUMN IF NOT EXISTS "risks" text[];
