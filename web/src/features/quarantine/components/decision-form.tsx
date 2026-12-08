"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { decideQuarantineAction } from "../actions";

export function DecisionForm({ caseId, revision, approvable }: { caseId: string; revision: string; approvable: boolean }) {
  const [state, action, pending] = useActionState(decideQuarantineAction, { status: "idle" });
  const [reason, setReason] = useState("");
  return (
    <form action={action} className="flex flex-col gap-3 border-t pt-4">
      <input type="hidden" name="caseId" value={caseId} />
      <input type="hidden" name="revision" value={revision} />
      <label className="flex flex-col gap-2 font-medium">
        Motivo de la decisión
        <Textarea name="reason" required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        {approvable && <Button type="submit" name="decision" value="approve" disabled={pending}>Aprobar</Button>}
        <Button type="submit" name="decision" value="reject" variant="destructive" disabled={pending}>Rechazar</Button>
      </div>
      {pending && <p role="status" className="text-sm">Enviando decisión…</p>}
      {state.status !== "idle" && <p role={state.status === "error" ? "alert" : "status"} className="text-sm">{state.message}</p>}
    </form>
  );
}
