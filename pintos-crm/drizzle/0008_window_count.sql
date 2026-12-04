-- Windows are now counted in Measure (surface "windows", count stored in sqft).
-- Link the per-window cleaning service to that count, but only when no service
-- is linked to windows yet, so a choice made in Settings is never overridden.
UPDATE "services"
SET "measure_surface" = 'windows'
WHERE "id" = (
  SELECT "id" FROM "services"
  WHERE "measure_surface" IS NULL AND "unit" = 'each' AND "name" ILIKE '%window%'
  ORDER BY "sort_order", "name"
  LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM "services" WHERE "measure_surface" = 'windows');
