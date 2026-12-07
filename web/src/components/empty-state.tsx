import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

type EmptyStateProps = {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
};

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="relative flex min-h-72 flex-col items-center justify-center gap-4 overflow-hidden rounded-2xl border border-dashed bg-card/60 p-8 text-center">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle,var(--border)_1px,transparent_1px)] mask-[radial-gradient(ellipse_at_center,black_10%,transparent_65%)] bg-size-[18px_18px]"
      />
      <div className="relative flex size-12 items-center justify-center rounded-xl border bg-card shadow-raised">
        <Icon className="size-5 text-foreground" aria-hidden />
        <span aria-hidden className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-card bg-identity-accent" />
      </div>
      <div className="relative space-y-1.5">
        <p className="text-base font-semibold tracking-tight">{title}</p>
        <p className="max-w-sm text-sm text-pretty text-muted-foreground">{description}</p>
      </div>
      {action ? <div className="relative">{action}</div> : null}
    </div>
  );
}
