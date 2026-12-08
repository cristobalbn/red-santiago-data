import { ArrowUpRight, Columns3 } from "lucide-react";

import { Shared, SharedLink } from "@/components/shared-element";
import { formatDateTime } from "@/lib/format";

import { LAYERS } from "../domain";
import { listDatasets } from "../server/queries";

export async function DatasetList() {
  const { datasets, unavailable } = await listDatasets();

  return LAYERS.map(({ layer, title, summary }) => {
    const items = datasets.filter((dataset) => dataset.layer === layer);
    return (
      <section key={layer} aria-labelledby={`layer-${layer}`} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="space-y-1">
            <h2 id={`layer-${layer}`} className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
              <span aria-hidden className="size-2.5 rounded-full border-2 border-identity-accent bg-card" />
              {title}
            </h2>
            <p className="text-sm text-muted-foreground">{summary}</p>
          </div>
          <span className="text-sm text-muted-foreground tabular-nums">
            {unavailable.includes(layer) ? "No se pudo leer el catálogo" : `${items.length} tablas`}
          </span>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((dataset) => (
            <SharedLink
              key={dataset.name}
              href={`/catalog/${dataset.database}/${dataset.name}`}
              carry={
                <Shared name={`dataset-${dataset.database}-${dataset.name}`}>
                  <span className="inline-block text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.04em]">{dataset.name}</span>
                </Shared>
              }
              className="group/dataset flex min-h-40 flex-col gap-3 rounded-2xl border bg-card p-5 shadow-surface outline-none transition-[border-color,box-shadow,transform] duration-(--duration-base) ease-(--ease-out-soft) hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-raised focus-visible:ring-3 focus-visible:ring-ring/25 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="min-w-0 font-mono text-sm font-medium [overflow-wrap:anywhere]">
                  <Shared name={`dataset-${dataset.database}-${dataset.name}`}>
                    <span className="inline-block">{dataset.name}</span>
                  </Shared>
                </h3>
                <ArrowUpRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-base) group-hover/dataset:translate-x-0.5 group-hover/dataset:-translate-y-0.5 group-hover/dataset:text-foreground motion-reduce:transition-none"
                />
              </div>
              <p className="line-clamp-2 text-sm text-pretty text-muted-foreground">
                {dataset.description ?? "Sin descripción"}
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <Columns3 className="size-3.5" aria-hidden />
                  {dataset.columns.length} columnas
                </span>
                <span>{dataset.format}</span>
                {dataset.updatedAt ? <span>actualizada {formatDateTime(dataset.updatedAt)}</span> : null}
              </div>
            </SharedLink>
          ))}
        </div>
      </section>
    );
  });
}
