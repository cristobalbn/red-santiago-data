"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { decideQuarantineAction } from "../actions";

export function DecisionForm({ caseId, revision, approvable }: { caseId: string; revision: string; approvable: boolean }) {
  const [state, action, pending] = useActionState(decideQuarantineAction, { status: "idle" });
  const [reason, setReason] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const messageId = useId();
  const failed = state.status === "error";

  // The pressed button is disabled while the request runs, which drops the keyboard focus.
  useEffect(() => {
    if (state.status === "error") field.current?.focus();
  }, [state]);
  return (
    <form action={action} className="flex flex-col gap-3 border-t pt-4">
      <input type="hidden" name="caseId" value={caseId} />
      <input type="hidden" name="revision" value={revision} />
      <label className="flex flex-col gap-2 font-medium">
        Motivo de la decisión
        <Textarea ref={field} aria-describedby={failed ? messageId : undefined} name="reason" required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        {approvable && <Button type="submit" name="decision" value="approve" disabled={pending}>Aprobar</Button>}
        <Button type="submit" name="decision" value="reject" variant="destructive" disabled={pending}>Rechazar</Button>
      </div>
      {pending && <p role="status" className="text-sm">Enviando decisión…</p>}
      {state.status !== "idle" && <p id={messageId} role={failed ? "alert" : "status"} className="text-sm">{state.message}</p>}
    </form>
  );
}
