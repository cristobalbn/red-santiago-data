import { Download, Info } from "lucide-react";

import { StatusPill } from "@/components/dashboard/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export type IndicatorDefinition = {
  term: string;
  description: string;
};

type PublicationMetaBarProps = {
  publishedAt: Date;
  isStale: boolean;
  scope: string;
  exportHref?: string;
  exportLabel?: string;
  definitions?: readonly IndicatorDefinition[];
};

/**
 * Displays confirmed publication provenance (red.cl), freshness, active scope,
 * an optional server-authorized CSV export link and visible indicator definitions.
 */
export function PublicationMetaBar({
  publishedAt,
  isStale,
  scope,
  exportHref,
  exportLabel = "Exportar CSV",
  definitions,
}: PublicationMetaBarProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <p>
            Datos de red.cl. Versión publicada el{" "}
            <time dateTime={publishedAt.toISOString()}>{formatDateTime(publishedAt)}</time>.
          </p>
          {isStale ? <StatusPill tone="caution">Publicación desactualizada</StatusPill> : null}
          <span className="text-muted-foreground">{scope}</span>
        </div>
        {exportHref ? (
          <a
            href={exportHref}
            download
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0")}
          >
            <Download className="size-3.5" aria-hidden />
            {exportLabel}
          </a>
        ) : null}
      </div>
      {definitions && definitions.length > 0 ? (
        <details className="group rounded-xl border bg-card/60 px-4 py-2.5 text-xs">
          <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40 rounded-sm">
            <Info className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span>Definiciones de indicadores y alcance</span>
            <span className="ml-auto text-muted-foreground group-open:hidden">Mostrar</span>
            <span className="ml-auto hidden text-muted-foreground group-open:inline">Ocultar</span>
          </summary>
          <dl className="mt-3 grid gap-x-6 gap-y-2 border-t pt-3 sm:grid-cols-2 lg:grid-cols-3">
            {definitions.map((item) => (
              <div key={item.term} className="space-y-0.5">
                <dt className="font-medium text-foreground">{item.term}</dt>
                <dd className="text-pretty text-muted-foreground">{item.description}</dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
    </div>
  );
}
