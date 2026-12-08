UPDATE "roles"
SET "permissions" = "permissions" || ARRAY(
  SELECT grant_code
  FROM unnest(ARRAY['quarantine:review', 'loads:run']) AS defaults(grant_code)
  WHERE NOT (grant_code = ANY("roles"."permissions"))
)
WHERE "name" = 'admin';
