"use client";

import { RefreshCw } from "lucide-react";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";

import { type SyncState, syncAction } from "../actions";

function message(state: SyncState): string | null {
  if (state.status === "error") return state.message;
  if (state.status === "ok") {
    const { runs, quality } = state.summary;
    return `Ejecuciones: ${runs.imported} nuevas, ${runs.updated} actualizadas · Calidad: ${quality.invocations} evaluaciones`;
  }
  return null;
}

export function SyncButton() {
  const [state, action, pending] = useActionState(syncAction, { status: "idle" });
  const text = message(state);

  return (
    <form action={action} className="flex items-center gap-3">
      {text ? (
        <p
          role="status"
          aria-live="polite"
          className={state.status === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
        >
          {text}
        </p>
      ) : null}
      <Button type="submit" variant="outline" disabled={pending}>
        <RefreshCw className={pending ? "animate-spin" : undefined} aria-hidden />
        {pending ? "Sincronizando…" : "Sincronizar datos"}
      </Button>
    </form>
  );
}
