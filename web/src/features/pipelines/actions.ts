"use server";

import { refresh } from "next/cache";

import { syncRuns, type SyncSummary } from "./server/sync-runs";

export type SyncState =
  | { status: "idle" }
  | { status: "ok"; summary: SyncSummary }
  | { status: "error"; message: string };

// TODO(auth): restrict to users with the "pipelines:sync" permission once Cognito is wired.
export async function syncRunsAction(): Promise<SyncState> {
  try {
    const summary = await syncRuns();
    refresh();
    return { status: "ok", summary };
  } catch (error) {
    console.error("syncRuns failed", error);
    return { status: "error", message: "No se pudo sincronizar con el data lake. Revisa las credenciales de AWS." };
  }
}
