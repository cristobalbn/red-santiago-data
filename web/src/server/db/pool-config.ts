import { readFileSync } from "node:fs";

import type { PoolConfig } from "pg";

/**
 * Connection settings. When DATABASE_SSL_CA points to the RDS CA bundle the
 * connection is TLS with full certificate verification (RDS forces SSL);
 * locally (Docker) it is plain TCP.
 */
export function poolConfig(connectionString: string): PoolConfig {
  const caPath = process.env.DATABASE_SSL_CA;
  return {
    connectionString,
    ssl: caPath ? { ca: readFileSync(caPath, "utf-8"), rejectUnauthorized: true } : undefined,
  };
}
