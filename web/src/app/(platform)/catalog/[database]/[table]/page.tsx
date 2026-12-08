import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/dashboard/panel";
import { StatusPill } from "@/components/dashboard/status-pill";
import { Arrived, Carried, Shared } from "@/components/shared-element";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DatasetLineage } from "@/features/catalog/components/dataset-lineage";
import { DatasetQualityPanel } from "@/features/catalog/components/dataset-quality";
import { getDataset, getDatasetQuality } from "@/features/catalog/server/queries";
import { formatDateTime } from "@/lib/format";

async function DatasetDetail({ params }: { params: PageProps<"/catalog/[database]/[table]">["params"] }) {
  const { database, table } = await params;
  const dataset = await getDataset(database, table);
  if (!dataset) notFound();
  const quality = await getDatasetQuality(database, table);

  return (
    <>
      <PageHeader
        title={
          <Shared name={`dataset-${dataset.database}-${dataset.name}`}>
            <span className="inline-block">{dataset.name}</span>
          </Shared>
        }
        description={dataset.description ?? "Sin descripción"}
        actions={<StatusPill tone="positive">Capa {dataset.layer}</StatusPill>}
      />
      <Arrived />
      <dl className="grid gap-px overflow-hidden rounded-2xl border bg-border shadow-surface sm:grid-cols-2 lg:grid-cols-4">
        {[
          { term: "Base de datos", detail: <span className="font-mono">{dataset.database}</span> },
          { term: "Formato", detail: dataset.format },
          {
            term: "Particiones",
            detail: dataset.partitionKeys.length ? dataset.partitionKeys.join(", ") : "Sin particiones",
          },
          { term: "Actualizada", detail: dataset.updatedAt ? formatDateTime(dataset.updatedAt) : "—" },
        ].map(({ term, detail }) => (
          <div key={term} className="flex min-w-0 flex-col gap-1.5 bg-card p-4">
            <dt className="text-xs text-muted-foreground">{term}</dt>
            <dd className="text-sm font-medium">{detail}</dd>
          </div>
        ))}
        <div className="flex min-w-0 flex-col gap-1.5 bg-card p-4 sm:col-span-2 lg:col-span-4">
          <dt className="text-xs text-muted-foreground">Ubicación</dt>
          <dd className="font-mono text-sm break-all">{dataset.location ?? "—"}</dd>
        </div>
      </dl>
      <Panel
        id="dataset-columns"
        flush
        title="Esquema"
        description={`${dataset.columns.length} columnas registradas en el Glue Data Catalog.`}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Columna</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Descripción</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {dataset.columns.map((column) => (
              <TableRow key={column.name}>
                <TableCell className="font-mono font-medium">{column.name}</TableCell>
                <TableCell>
                  <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">{column.type}</span>
                </TableCell>
                <TableCell className="whitespace-normal text-muted-foreground">
                  {column.description ?? "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
      <DatasetLineage database={dataset.database} name={dataset.name} />
      <DatasetQualityPanel quality={quality} />
    </>
  );
}

export default function DatasetPage(props: PageProps<"/catalog/[database]/[table]">) {
  return (
    <>
      <Link href="/catalog" className="group/back -mb-2 inline-flex w-fit items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-sm text-muted-foreground shadow-surface transition-colors hover:text-foreground">
        <ArrowLeft className="size-4 transition-transform group-hover/back:-translate-x-0.5 motion-reduce:transition-none" aria-hidden /> Catálogo
      </Link>
      <Suspense
        fallback={
          <div aria-busy="true" className="flex flex-col gap-7">
            <Carried fallback={<Skeleton className="h-11 w-56 rounded-xl" />} />
            <Skeleton className="h-96 w-full rounded-2xl" />
          </div>
        }
      >
        <DatasetDetail params={props.params} />
      </Suspense>
    </>
  );
}
