"use server";

import { PERMISSIONS } from "@/server/auth/permissions";

import { decisionInput } from "./domain";
import { runOperatorAction, type OperatorActionState } from "./server/action";
import { decisionResult, invokeOperator } from "./server/operator";
import { getQuarantine } from "./server/queries";

export async function decideQuarantineAction(_previous: OperatorActionState, form: FormData): Promise<OperatorActionState> {
  return runOperatorAction(PERMISSIONS.reviewQuarantine, "quarantine", form, async (data, actor, record) => {
    const parsed = decisionInput.safeParse({
      caseId: data.get("caseId"),
      decision: data.get("decision"),
      revision: data.get("revision"),
      reason: data.get("reason"),
    });
    if (!parsed.success) {
      return { status: "error", code: "invalid", message: "Selecciona una decisión e indica un motivo de 5 a 500 caracteres." };
    }
    const input = parsed.data;
    record({ decision: input.decision, revision: input.revision, reason: input.reason }, input.caseId);

    const item = (await getQuarantine())?.open.find(({ id }) => id === input.caseId);
    if (!item || item.status !== "pending" || item.revision !== input.revision) {
      return { status: "error", code: "conflict", message: "El caso cambió. Revisa la versión vigente antes de decidir." };
    }
    if (input.decision === "approve" && !item.approvable) {
      return { status: "error", code: "invalid", message: "Este caso solo admite el rechazo." };
    }

    const result = await invokeOperator({ action: "decide", ...input, actor }, decisionResult);
    if (!result.ok) return { status: "error", code: result.code, message: result.message };
    return {
      status: "ok",
      message: input.decision === "approve" ? "Caso aprobado." : "Caso rechazado.",
      details: { published: result.published, rebuildStarted: result.rebuildStarted },
    };
  });
}
