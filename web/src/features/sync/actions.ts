"use server";

import { refresh } from "next/cache";

import { type SyncAllSummary, syncAll } from "./server/sync-all";

export type SyncState =
  | { status: "idle" }
  | { status: "ok"; summary: SyncAllSummary }
  | { status: "error"; message: string };

// TODO(auth): restrict to users with the "platform:sync" permission once Cognito is wired.
export async function syncAction(): Promise<SyncState> {
  try {
    const summary = await syncAll();
    refresh();
    return { status: "ok", summary };
  } catch (error) {
    console.error("sync failed", error);
    return { status: "error", message: "No se pudo sincronizar con el data lake. Revisa las credenciales de AWS." };
  }
}
