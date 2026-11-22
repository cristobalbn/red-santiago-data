import path from "node:path";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

import { poolConfig } from "@/server/db/pool-config";

/**
 * Applies pending migrations at startup (the private RDS is not reachable from
 * outside the VPC). Drizzle records applied migrations, and a Postgres advisory
 * lock keeps concurrent cold starts from running them twice.
 */
export async function runMigrations(): Promise<void> {
  const pool = new Pool({ ...poolConfig(process.env.DATABASE_URL ?? ""), max: 1 });
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock(727201)");
    await migrate(drizzle(client), { migrationsFolder: path.join(process.cwd(), "migrations") });
    console.info("Database migrations are up to date");
  } finally {
    await client.query("select pg_advisory_unlock(727201)").catch(() => undefined);
    client.release();
    await pool.end();
  }
}
