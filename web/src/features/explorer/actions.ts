"use server";

import { PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError, requirePermission } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { auditLogs } from "@/server/db/schema";
import { AthenaQueryError, type QueryResult, runQuery } from "@/server/integrations/athena";

import { checkReadOnlySql, estimateCostUsd, MAX_ROWS } from "./sql";

export type ExplorerState =
  | { status: "idle" }
  | { status: "error"; sql: string; message: string }
  | { status: "ok"; sql: string; result: QueryResult; costUsd: number };

export async function runQueryAction(_prev: ExplorerState, formData: FormData): Promise<ExplorerState> {
  // A direct caller may send anything, not only the form.
  const sql = String((formData instanceof FormData ? formData.get("sql") : null) ?? "");
  let userId: string;
  try {
    userId = (await requirePermission(PERMISSIONS.query)).id;
  } catch (error) {
    if (error instanceof ForbiddenError) return { status: "error", sql, message: "No tienes permiso para ejecutar consultas." };
    throw error;
  }
  const check = checkReadOnlySql(sql);
  if (!check.ok) return { status: "error", sql, message: check.error };

  try {
    const result = await runQuery(check.sql, MAX_ROWS);
    try {
      await db().insert(auditLogs).values({
        userId,
        action: "explorer.query",
        entity: "athena",
        entityId: result.queryId,
        metadata: { sql: check.sql.slice(0, 2000), bytesScanned: result.bytesScanned },
      });
    } catch (error) {
      console.error("Explorer query audit failed", error);
      return {
        status: "error",
        sql,
        message: "La consulta se ejecutó, pero no se pudo registrar su auditoría. No la repitas sin consultar con un administrador, ya que podría generar otro cargo.",
      };
    }
    return {
      status: "ok",
      sql,
      result,
      costUsd: estimateCostUsd(result.bytesScanned),
    };
  } catch (error) {
    if (error instanceof AthenaQueryError) return { status: "error", sql, message: error.message };
    console.error("Explorer query failed", error);
    return { status: "error", sql, message: "No se pudo ejecutar la consulta. Vuelve a intentarlo en unos minutos." };
  }
}
