ALTER TABLE "invitations" DROP CONSTRAINT "invitations_role_id_roles_id_fk";
--> statement-breakpoint
ALTER TABLE "invitations" ALTER COLUMN "role_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "base_role" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "roles_area_name_uq" ON "roles" USING btree (lower("name")) WHERE "roles"."base_role" is not null;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_open_role_ck" CHECK ("invitations"."status" <> 'open' or "invitations"."role_id" is not null);--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_base_role_ck" CHECK ("roles"."base_role" = 'analyst');--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_area_not_admin_ck" CHECK ("roles"."base_role" is null or not ("roles"."permissions" && array['admin:users', 'admin:audit']));
--> statement-breakpoint
-- network:view covered every tab of the network analysis: each tab now has its own permission.
UPDATE "roles"
SET "permissions" = "permissions" || ARRAY(
  SELECT grant_code
  FROM unnest(ARRAY[
    'network-compare:view',
    'network-stops:view',
    'network-routes:view',
    'network-operators:view',
    'network-times:view'
  ]) AS tabs(grant_code)
  WHERE NOT (grant_code = ANY("roles"."permissions"))
)
WHERE 'network:view' = ANY("permissions");
