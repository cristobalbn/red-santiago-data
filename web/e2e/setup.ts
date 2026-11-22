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
};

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
    }).onConflictDoNothing();
    const admin = DEFAULT_ROLES[0];
    await db.insert(roles).values(admin).onConflictDoNothing();
    const [role] = await db.select().from(roles).where(eq(roles.name, admin.name));
    await db.insert(userRoles).values({ userId: testAdmin.userId, roleId: role.id }).onConflictDoNothing();
  } finally {
    await pool.end();
  }
}
