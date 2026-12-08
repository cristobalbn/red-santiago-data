import "server-only";

import { refresh } from "next/cache";

import { tryAudit } from "@/server/audit";
import type { Permission } from "@/server/auth/permissions";
import { ForbiddenError, requirePermission, sessionUserId } from "@/server/auth/session";

import { operatorAvailable, OperatorError } from "./operator";

export type OperatorActionState = { status: "idle" } | { status: "ok" | "error"; message: string };
type Result = {
  status: "ok" | "error";
  message: string;
  code?: string;
  entityId?: string;
  details?: Record<string, unknown>;
};

export async function runOperatorAction(
  permission: Permission,
  entity: "quarantine" | "load",
  form: FormData,
  run: (data: FormData, actor: string, record: (details: Record<string, unknown>, entityId?: string) => void) => Promise<Result>,
): Promise<OperatorActionState> {
  let userId: string | null = null;
  let entityId: string | undefined;
  let details: Record<string, unknown> | undefined;
  let result: Result;
  try {
    const user = await requirePermission(permission);
    userId = user.id;
    result = await run(form instanceof FormData ? form : new FormData(), user.email, (fields, id) => {
      details = fields;
      entityId = id;
      if (!operatorAvailable()) throw new OperatorError("unavailable");
    });
  } catch (error) {
    if (error instanceof ForbiddenError) {
      userId ??= await sessionUserId();
      result = { status: "error", code: "forbidden", message: "No tienes permiso para realizar esta operación." };
    } else if (error instanceof OperatorError) {
      result = { status: "error", code: error.code, message: error.message };
    } else {
      console.error("Could not handle operator action", error);
      result = { status: "error", code: "failed", message: "No se pudo preparar la operación." };
    }
  }
  await tryAudit({
    userId,
    action: entity === "quarantine" ? "quarantine.decide" : "loads.run",
    entity,
    entityId: result.entityId ?? entityId ?? null,
    metadata: { ...details, ...result.details, result: result.status, code: result.code },
  });
  if (result.status === "ok" || ["busy", "cooldown"].includes(result.code ?? "")) refresh();
  return { status: result.status, message: result.message };
}
