"use server";

import { refresh } from "next/cache";

import { PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError, requirePermission } from "@/server/auth/session";
import { db } from "@/server/db/client";
import { auditLogs } from "@/server/db/schema";

import { type SyncAllSummary, syncAll } from "./server/sync-all";

export type SyncState =
  | { status: "idle" }
  | { status: "ok"; summary: SyncAllSummary }
  | { status: "error"; message: string };

export async function syncAction(): Promise<SyncState> {
  try {
    const user = await requirePermission(PERMISSIONS.sync);
    const summary = await syncAll();
    await db().insert(auditLogs).values({ userId: user.id, action: "platform.sync", entity: "data_lake", metadata: summary });
    refresh();
    return { status: "ok", summary };
  } catch (error) {
    if (error instanceof ForbiddenError) return { status: "error", message: "No tienes permiso para sincronizar." };
    console.error("sync failed", error);
    return { status: "error", message: "No se pudo sincronizar con el data lake. Revisa las credenciales de AWS." };
  }
}
