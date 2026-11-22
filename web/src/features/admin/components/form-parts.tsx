import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

import type { AdminActionState } from "../actions";

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function ActionMessage({ state, className }: { state: AdminActionState; className?: string }) {
  if (state.status === "idle") return null;
  return (
    <p
      role={state.status === "error" ? "alert" : "status"}
      aria-live="polite"
      className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-muted-foreground", className)}
    >
      {state.message}
    </p>
  );
}
