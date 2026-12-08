import "server-only";

import { db } from "@/server/db/client";
import { auditLogs } from "@/server/db/schema";

/**
 * For an outcome that is already decided: a failed write must not hide it from
 * whoever asked. Changes that commit in PostgreSQL write their entry in the same
 * transaction instead.
 */
export async function tryAudit(entry: typeof auditLogs.$inferInsert): Promise<boolean> {
  try {
    await db().insert(auditLogs).values(entry);
    return true;
  } catch (error) {
    console.error(`Could not audit ${entry.action}`, error);
    return false;
  }
}
