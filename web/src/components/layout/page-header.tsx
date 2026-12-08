import type { ReactNode } from "react";

type PageHeaderProps = {
  title: ReactNode;
  description?: string;
  actions?: ReactNode;
  /** Section tabs; they sit on the header's bottom rule. */
  children?: ReactNode;
};

export function PageHeader({ title, description, actions, children }: PageHeaderProps) {
  return (
    <div className={children ? "flex flex-col gap-6 border-b" : "flex flex-col border-b pb-6"}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 space-y-2">
          <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.04em] text-balance">
            {title}
          </h1>
          {description ? (
            <p className="max-w-[62ch] text-[0.9375rem] leading-relaxed text-pretty text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}
