-- Before view permissions, any assigned role allowed these reads.
-- Preserve that access without changing action permissions or role assignments.
UPDATE "roles"
SET "permissions" = "permissions" || ARRAY(
  SELECT grant_code
  FROM unnest(ARRAY[
    'network:view',
    'routes:view',
    'overview:view',
    'catalog:view',
    'quality:view',
    'pipelines:view',
    'monitoring:view',
    'sources:view'
  ]) AS defaults(grant_code)
  WHERE NOT (grant_code = ANY("roles"."permissions"))
);
