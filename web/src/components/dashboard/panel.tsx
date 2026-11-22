import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type PanelProps = {
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Let the body touch the panel edges (tables, charts with their own padding). */
  flush?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
};

/** Titled surface for tables, charts and forms. Tables sit flush against its border. */
export function Panel({ title, description, actions, flush, id, className, children }: PanelProps) {
  return (
    <section
      aria-labelledby={title && id ? id : undefined}
      className={cn("min-w-0 overflow-hidden rounded-2xl border bg-card shadow-surface", className)}
    >
      {title ? (
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-5 pt-5 pb-4">
          <div className="min-w-0 space-y-1">
            <h2 id={id} className="text-base leading-snug font-semibold tracking-tight">
              {title}
            </h2>
            {description ? <p className="text-sm text-pretty text-muted-foreground">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn(flush ? (title ? "border-t" : undefined) : "px-5 pb-5")}>{children}</div>
    </section>
  );
}
