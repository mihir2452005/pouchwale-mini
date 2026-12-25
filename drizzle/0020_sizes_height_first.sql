-- On 25 Dec 2026 the pouch sizes were typed as height, width, gusset into fields that asked for the width first, so
-- height and width were saved the wrong way round. Turns exactly those sizes round, once; any other size is left alone.
UPDATE "settings" SET "value" = jsonb_set("value", '{dims}', '{"s":{"w":110,"h":155,"g":35},"m":{"w":160,"h":230,"g":45},"l":{"w":230,"h":300,"g":55}}'::jsonb)
WHERE "key" IN ('pricing', 'pricing_draft') AND "value"->'dims' = '{"s":{"w":155,"h":110,"g":35},"m":{"w":230,"h":160,"g":45},"l":{"w":300,"h":230,"g":55}}'::jsonb;--> statement-breakpoint
UPDATE "settings" SET "value" = jsonb_set("value", '{pricing,dims}', '{"s":{"w":110,"h":155,"g":35},"m":{"w":160,"h":230,"g":45},"l":{"w":230,"h":300,"g":55}}'::jsonb)
WHERE "key" = 'live_snapshot' AND "value"#>'{pricing,dims}' = '{"s":{"w":155,"h":110,"g":35},"m":{"w":230,"h":160,"g":45},"l":{"w":300,"h":230,"g":55}}'::jsonb;--> statement-breakpoint
UPDATE "orders" SET "items" = (
  SELECT jsonb_agg(CASE
    WHEN it->'dims' = '{"w":155,"h":110,"g":35}'::jsonb THEN jsonb_set(it, '{dims}', '{"w":110,"h":155,"g":35}'::jsonb)
    WHEN it->'dims' = '{"w":230,"h":160,"g":45}'::jsonb THEN jsonb_set(it, '{dims}', '{"w":160,"h":230,"g":45}'::jsonb)
    WHEN it->'dims' = '{"w":300,"h":230,"g":55}'::jsonb THEN jsonb_set(it, '{dims}', '{"w":230,"h":300,"g":55}'::jsonb)
    ELSE it END ORDER BY n)
  FROM jsonb_array_elements("items") WITH ORDINALITY AS t(it, n))
WHERE jsonb_path_exists("items", '$[*].dims ? (@.w == 155 && @.h == 110 && @.g == 35)') OR jsonb_path_exists("items", '$[*].dims ? (@.w == 230 && @.h == 160 && @.g == 45)') OR jsonb_path_exists("items", '$[*].dims ? (@.w == 300 && @.h == 230 && @.g == 55)');
