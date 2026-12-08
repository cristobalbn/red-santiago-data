"use server";

import { loadInput, parseRouteCodes } from "@/features/quarantine/domain";
import { runOperatorAction, type OperatorActionState } from "@/features/quarantine/server/action";
import { invokeOperator, loadResult } from "@/features/quarantine/server/operator";
import { PERMISSIONS } from "@/server/auth/permissions";

export async function launchLoadAction(_previous: OperatorActionState, form: FormData): Promise<OperatorActionState> {
  return runOperatorAction(PERMISSIONS.runLoads, "load", form, async (data, actor, record) => {
    const parsed = loadInput.safeParse({ type: data.get("type"), codes: parseRouteCodes(data.get("codes")), reason: data.get("reason") });
    if (!parsed.success) {
      return {
        status: "error",
        code: "invalid",
        message: "Indica un motivo de 5 a 500 caracteres y, para recorridos seleccionados, entre 1 y 20 códigos válidos.",
      };
    }
    const input = parsed.data;
    record(input);
    const result = await invokeOperator({ action: "load", ...input, actor }, loadResult);
    if (!result.ok) return { status: "error", code: result.code, message: result.message };
    return { status: "ok", message: "Carga solicitada.", entityId: result.loadId, details: { runId: result.runId } };
  });
}
