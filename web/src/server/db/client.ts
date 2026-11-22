import "server-only";

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { env } from "@/server/env";
import { poolConfig } from "./pool-config";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

// One small pool per server instance. In Lambda each instance serves one
// request at a time, so a pool of 1-2 keeps RDS (t4g.micro) connections low.
const globalForDb = globalThis as unknown as { db?: Database };

export function db(): Database {
  if (!globalForDb.db) {
    const { DATABASE_URL, DB_POOL_MAX } = env();
    const pool = new Pool({ ...poolConfig(DATABASE_URL), max: DB_POOL_MAX, idleTimeoutMillis: 10_000 });
    globalForDb.db = drizzle(pool, { schema });
  }
  return globalForDb.db;
}
