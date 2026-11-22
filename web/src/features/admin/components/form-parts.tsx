import { cn } from "@/lib/utils";

import type { AdminActionState } from "../actions";

export function ActionMessage({ state, className }: { state: AdminActionState; className?: string }) {
  if (state.status === "idle") return null;
  return (
    <p
      role={state.status === "error" ? "alert" : "status"}
      aria-live="polite"
      className={cn(
        "text-sm motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200",
        state.status === "error" ? "text-destructive" : "text-muted-foreground",
        className,
      )}
    >
      {state.message}
    </p>
  );
}
