"use server";

import { AthenaQueryError, type QueryResult, runQuery } from "@/server/integrations/athena";

import { checkReadOnlySql, estimateCostUsd, MAX_ROWS } from "./sql";

export type ExplorerState =
  | { status: "idle" }
  | { status: "error"; sql: string; message: string }
  | { status: "ok"; sql: string; result: QueryResult; costUsd: number };

// TODO(auth): restrict to users with the "explorer:query" permission once Cognito is wired.
export async function runQueryAction(_prev: ExplorerState, formData: FormData): Promise<ExplorerState> {
  const sql = String(formData.get("sql") ?? "");
  const check = checkReadOnlySql(sql);
  if (!check.ok) return { status: "error", sql, message: check.error };

  try {
    const result = await runQuery(check.sql, MAX_ROWS);
    return {
      status: "ok",
      sql,
      result,
      costUsd: estimateCostUsd(result.bytesScanned),
    };
  } catch (error) {
    if (error instanceof AthenaQueryError) return { status: "error", sql, message: error.message };
    console.error("Explorer query failed", error);
    return { status: "error", sql, message: "No se pudo ejecutar la consulta. Revisa las credenciales de AWS." };
  }
}
