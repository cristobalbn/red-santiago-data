import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/** Native <select> styled like the other inputs (keeps native a11y and mobile pickers). */
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 rounded-lg border border-input bg-card px-3 text-sm shadow-surface transition-colors hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
