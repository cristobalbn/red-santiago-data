import { cn } from "@/lib/utils";

import type { AdminActionState } from "../actions";

export function ActionMessage({ state, className }: { state: AdminActionState; className?: string }) {
  if (state.status === "idle") return null;
  return (
    <p
      role={state.status === "ok" ? "status" : "alert"}
      aria-live="polite"
      className={cn(
        "text-sm motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200",
        state.status === "ok" ? "text-muted-foreground" : "text-destructive",
        className,
      )}
    >
      {state.message}
    </p>
  );
}
