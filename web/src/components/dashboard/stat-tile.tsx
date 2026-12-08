import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { CountUp } from "./count-up";

type StatTileProps = {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  /** Marks the value as needing attention (it turns red). */
  alert?: boolean;
  /** "board" renders the dark departure-board surface used for the headline metric. */
  surface?: "card" | "board";
  className?: string;
};

/** A single KPI inside a bento grid. Value first, label below, hint last. */
export function StatTile({ label, value, hint, icon: Icon, alert, surface = "card", className }: StatTileProps) {
  const board = surface === "board";
  const valueClass = cn(
    "mt-auto pt-6 text-[clamp(1.75rem,3vw,2.375rem)] leading-none font-semibold tracking-[-0.04em] tabular-nums",
    alert && (board ? "text-signal" : "text-destructive"),
  );
  return (
    <div
      className={cn(
        "relative flex min-h-36 min-w-0 flex-col overflow-hidden rounded-2xl border p-5",
        board ? "board-surface beam border-board-line text-board-foreground" : "bg-card shadow-surface",
        className,
      )}
    >
      <dt className={cn("pr-10 text-sm font-medium", board ? "text-board-foreground" : "text-foreground")}>{label}</dt>
      {Icon ? (
        <span
          aria-hidden
          className={cn(
            "absolute top-4 right-4 flex size-8 items-center justify-center rounded-lg border",
            board ? "border-board-line bg-board-raised text-board-muted" : "bg-muted/50 text-muted-foreground",
          )}
        >
          <Icon className="size-4" />
        </span>
      ) : null}
      {typeof value === "string" ? <CountUp value={value} className={valueClass} /> : <dd className={valueClass}>{value}</dd>}
      {hint ? (
        <dd className={cn("mt-1.5 text-xs leading-snug", board ? "text-board-muted" : "text-muted-foreground")}>{hint}</dd>
      ) : null}
    </div>
  );
}
