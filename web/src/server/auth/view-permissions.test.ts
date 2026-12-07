import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { DEFAULT_ROLES, PERMISSIONS, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { loadUser, upsertUserOnLogin } from "@/server/auth/users";
import * as schema from "@/server/db/schema";

vi.mock("@/server/env", () => ({
  env: () => ({ APP_URL: "http://localhost", BOOTSTRAP_ADMIN_EMAIL: "admin@example.test" }),
}));
vi.mock("@/server/db/client", () => ({ db: () => database }));

const port = process.env.RSD_AUTH_TEST_POSTGRES_PORT;
const databaseName = `view_permissions_${randomUUID().replaceAll("-", "")}`;
const connection = {
  host: "127.0.0.1",
  port: Number(port),
  user: "rsd_e2e",
  password: "rsd_e2e",
  database: "rsd_e2e",
};
const adminPool = new Pool(connection);
const pool = new Pool({ ...connection, database: databaseName });
const database = drizzle(pool, { schema });
const { roles, userRoles } = schema;

const migrationsDir = path.resolve(process.cwd(), "src/server/db/migrations");
const viewGrants = Object.values(VIEW_PERMISSIONS).sort();

function preViewMigrationsCopy(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "rsd-migrations-0004-"));
  cpSync(migrationsDir, dir, { recursive: true });
  rmSync(path.join(dir, "0005_view_permissions.sql"));
  rmSync(path.join(dir, "meta", "0005_snapshot.json"));
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { idx: number }[] };
  journal.entries = journal.entries.filter((entry) => entry.idx < 5);
  writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  return dir;
}

describe.skipIf(!port)("view permissions migration and revocation with PostgreSQL", () => {
  let preViewDir = "";

  beforeAll(async () => {
    await adminPool.query(`create database "${databaseName}"`);
    preViewDir = preViewMigrationsCopy();
  });

  afterAll(async () => {
    if (preViewDir) rmSync(preViewDir, { recursive: true, force: true });
    try {
      await pool.end();
      await adminPool.query(`drop database if exists "${databaseName}"`);
    } finally {
      await adminPool.end();
    }
  });

  it("backfills view permissions on existing roles without granting action permissions, and honors later revocation", async () => {
    await migrate(database, { migrationsFolder: preViewDir });

    const legacyRoles = [
      { name: "admin", permissions: Object.values(PERMISSIONS) },
      { name: "analyst", permissions: [PERMISSIONS.sync, PERMISSIONS.query] },
      { name: "viewer", permissions: [] as string[] },
      { name: "ops_legacy", permissions: [PERMISSIONS.sync] },
    ];
    // Raw SQL: at this point the tables do not have the columns of later migrations.
    for (const role of legacyRoles) {
      await pool.query("insert into roles (name, permissions) values ($1, $2)", [role.name, role.permissions]);
    }

    const { rows: insertedRoles } = await pool.query<{ id: string; name: string }>("select id, name from roles");
    const roleIdByName = new Map(insertedRoles.map((role) => [role.name, role.id]));

    const { rows: seededUsers } = await pool.query<{ id: string }>(`
      insert into users (cognito_sub, email, display_name) values
        ('sub-admin', 'admin@example.test', 'Admin'),
        ('sub-analyst', 'analyst@example.test', 'Analyst'),
        ('sub-viewer', 'viewer@example.test', 'Viewer'),
        ('sub-ops', 'ops@example.test', 'Ops')
      returning id
    `);

    await database.insert(userRoles).values([
      { userId: seededUsers[0].id, roleId: roleIdByName.get("admin")! },
      { userId: seededUsers[1].id, roleId: roleIdByName.get("analyst")! },
      { userId: seededUsers[2].id, roleId: roleIdByName.get("viewer")! },
      { userId: seededUsers[3].id, roleId: roleIdByName.get("ops_legacy")! },
    ]);

    // Apply 0005_view_permissions and everything after it on top of 0000..0004.
    await migrate(database, { migrationsFolder: migrationsDir });

    for (const expected of DEFAULT_ROLES) {
      const [stored] = await database.select().from(roles).where(eq(roles.name, expected.name));
      expect([...stored.permissions].sort()).toEqual([...expected.permissions].sort());
    }

    const viewerUser = await loadUser(seededUsers[2].id);
    expect(viewerUser?.permissions).toEqual(viewGrants);
    expect(viewerUser?.permissions).not.toContain(PERMISSIONS.query);
    expect(viewerUser?.permissions).not.toContain(PERMISSIONS.manageUsers);
    expect(viewerUser?.permissions).not.toContain(PERMISSIONS.viewAudit);

    const opsUser = await loadUser(seededUsers[3].id);
    expect(opsUser?.permissions).toEqual([...viewGrants, PERMISSIONS.sync].sort());
    expect(opsUser?.permissions).not.toContain(PERMISSIONS.query);
    expect(opsUser?.permissions).not.toContain(PERMISSIONS.manageUsers);

    // Executing the migration SQL a second time adds no duplicate entries.
    const migrationSql = readFileSync(path.join(migrationsDir, "0005_view_permissions.sql"), "utf8");
    await pool.query(migrationSql);
    const [viewerRoleAfterRerun] = await database.select().from(roles).where(eq(roles.name, "viewer"));
    expect(viewerRoleAfterRerun.permissions).toHaveLength(viewGrants.length);

    // Revoking view permissions on a role takes effect immediately and survives subsequent logins.
    await database
      .update(roles)
      .set({ permissions: [VIEW_PERMISSIONS.catalog, VIEW_PERMISSIONS.overview] })
      .where(eq(roles.name, "viewer"));

    expect((await loadUser(seededUsers[2].id))?.permissions).toEqual([
      VIEW_PERMISSIONS.catalog,
      VIEW_PERMISSIONS.overview,
    ]);

    const login = await upsertUserOnLogin({
      sub: "sub-viewer",
      email: "viewer@example.test",
      name: "Viewer",
    });
    expect(login).toEqual({ userId: seededUsers[2].id, sessionVersion: 0 });
    expect((await loadUser(seededUsers[2].id))?.permissions).toEqual([
      VIEW_PERMISSIONS.catalog,
      VIEW_PERMISSIONS.overview,
    ]);

    // A new section-scoped role created after migration 0005 keeps only its explicit grants.
    const [catalogOnly] = await database
      .insert(roles)
      .values({ name: "catalog_reader", permissions: [VIEW_PERMISSIONS.catalog] })
      .returning();
    await database
      .update(userRoles)
      .set({ roleId: catalogOnly.id })
      .where(eq(userRoles.userId, seededUsers[3].id));
    expect((await loadUser(seededUsers[3].id))?.permissions).toEqual([VIEW_PERMISSIONS.catalog]);
  });
});
