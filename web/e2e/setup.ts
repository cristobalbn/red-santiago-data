import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

import { DEFAULT_ROLES } from "../src/server/auth/permissions";
import { roles, userRoles, users } from "../src/server/db/schema";
import { testEnv } from "./environment";

export const testAdmin = {
  userId: "c8264c99-aee7-418b-89dd-5c2a3363517c",
  sub: "browser-tests",
  email: "admin@example.test",
  name: "Admin de pruebas",
  sv: 0,
};

export const testAccounts = [
  { userId: "b71a7e8b-a4fc-4ae2-a0c2-2bf797ea0001", sub: "browser-viewer", email: "viewer@example.test", name: "Lectura de pruebas", role: "viewer", active: true, sv: 0 },
  { userId: "b71a7e8b-a4fc-4ae2-a0c2-2bf797ea0002", sub: "browser-analyst", email: "analyst@example.test", name: "Analista de pruebas", role: "analyst", active: true, sv: 0 },
  { userId: "b71a7e8b-a4fc-4ae2-a0c2-2bf797ea0003", sub: "browser-inactive", email: "inactive@example.test", name: "Inactivo de pruebas", role: "admin", active: false, sv: 0 },
];

export const testUsers = { admin: testAdmin, analyst: testAccounts[1], viewer: testAccounts[0] };

export default async function setup() {
  const pool = new Pool({ connectionString: testEnv.DATABASE_URL });
  try {
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder: "src/server/db/migrations" });
    await db.insert(users).values({
      id: testAdmin.userId,
      cognitoSub: testAdmin.sub,
      email: testAdmin.email,
      displayName: testAdmin.name,
    }).onConflictDoUpdate({ target: users.id, set: { sessionVersion: 0 } });
    const admin = DEFAULT_ROLES[0];
    await db.insert(roles).values(admin).onConflictDoNothing();
    const [role] = await db.select().from(roles).where(eq(roles.name, admin.name));
    await db.insert(userRoles).values({ userId: testAdmin.userId, roleId: role.id }).onConflictDoNothing();
    for (const account of testAccounts) {
      await db.insert(roles).values(DEFAULT_ROLES.find((entry) => entry.name === account.role)!).onConflictDoNothing();
      await db.insert(users).values({ id: account.userId, cognitoSub: account.sub, email: account.email, displayName: account.name, isActive: account.active })
        .onConflictDoUpdate({ target: users.id, set: { isActive: account.active, sessionVersion: 0 } });
      const [assignedRole] = await db.select().from(roles).where(eq(roles.name, account.role));
      await db.insert(userRoles).values({ userId: account.userId, roleId: assignedRole.id }).onConflictDoNothing();
    }
  } finally {
    await pool.end();
  }
}
