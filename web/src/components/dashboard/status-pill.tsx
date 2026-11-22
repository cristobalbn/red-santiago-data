import { cn } from "@/lib/utils";

/** Visual tone of a status; the label always carries the meaning, the dot only reinforces it. */
export type StatusTone = "positive" | "progress" | "caution" | "critical" | "neutral";

const TONE: Record<StatusTone, { pill: string; dot: string }> = {
  positive: { pill: "border-border bg-card text-foreground", dot: "bg-positive" },
  progress: { pill: "border-border bg-card text-foreground", dot: "status-dot-live bg-identity-accent text-identity-accent" },
  caution: { pill: "border-caution/30 bg-caution/8 text-caution", dot: "bg-caution" },
  critical: { pill: "border-destructive/25 bg-destructive/8 text-destructive", dot: "bg-destructive" },
  neutral: { pill: "border-dashed border-border bg-transparent text-muted-foreground", dot: "bg-muted-foreground/50" },
};

export function StatusPill({ tone, children, className }: { tone: StatusTone; children: React.ReactNode; className?: string }) {
  const style = TONE[tone];
  return (
    <span
      className={cn(
        "inline-flex h-6 w-fit shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap",
        style.pill,
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", style.dot)} />
      {children}
    </span>
  );
}
