import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";

import { LAYERS } from "../domain";
import { listDatasets } from "../server/queries";

export async function DatasetList() {
  const datasets = await listDatasets();

  return LAYERS.map(({ layer, title, summary }) => {
    const items = datasets.filter((dataset) => dataset.layer === layer);
    return (
      <section key={layer} aria-labelledby={`layer-${layer}`} className="space-y-3">
        <div className="space-y-0.5">
          <h2 id={`layer-${layer}`} className="text-lg font-semibold">
            {title} <span className="text-sm font-normal text-muted-foreground">· {items.length} tablas</span>
          </h2>
          <p className="text-sm text-muted-foreground">{summary}</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((dataset) => (
            <Link
              key={dataset.name}
              href={`/catalog/${dataset.database}/${dataset.name}`}
              className="rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Card className="h-full transition-colors hover:bg-muted/40">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="font-mono text-sm">{dataset.name}</CardTitle>
                    <Badge variant="secondary">{dataset.columns.length} columnas</Badge>
                  </div>
                  <CardDescription className="line-clamp-2">
                    {dataset.description ?? "Sin descripción"}
                  </CardDescription>
                  <p className="text-xs text-muted-foreground">
                    {dataset.format}
                    {dataset.updatedAt ? ` · actualizada ${formatDateTime(dataset.updatedAt)}` : null}
                  </p>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      </section>
    );
  });
}
