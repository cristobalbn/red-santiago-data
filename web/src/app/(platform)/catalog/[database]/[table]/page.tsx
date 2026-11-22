import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDataset } from "@/features/catalog/server/queries";
import { formatDateTime } from "@/lib/format";

async function DatasetDetail({ params }: { params: PageProps<"/catalog/[database]/[table]">["params"] }) {
  const { database, table } = await params;
  const dataset = await getDataset(database, table);
  if (!dataset) notFound();

  return (
    <>
      <PageHeader
        title={dataset.name}
        description={dataset.description ?? "Sin descripción"}
        actions={<Badge variant="outline">{dataset.layer.toUpperCase()}</Badge>}
      />
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-muted-foreground">Base de datos</dt>
        <dd className="font-mono">{dataset.database}</dd>
        <dt className="text-muted-foreground">Ubicación</dt>
        <dd className="font-mono break-all">{dataset.location ?? "—"}</dd>
        <dt className="text-muted-foreground">Formato</dt>
        <dd>{dataset.format}</dd>
        <dt className="text-muted-foreground">Particiones</dt>
        <dd>{dataset.partitionKeys.length ? dataset.partitionKeys.join(", ") : "Sin particiones"}</dd>
        <dt className="text-muted-foreground">Actualizada</dt>
        <dd>{dataset.updatedAt ? formatDateTime(dataset.updatedAt) : "—"}</dd>
      </dl>
      <div className="rounded-xl border">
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
                <TableCell className="font-mono">{column.name}</TableCell>
                <TableCell className="font-mono text-muted-foreground">{column.type}</TableCell>
                <TableCell className="whitespace-normal text-muted-foreground">
                  {column.description ?? "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

export default function DatasetPage(props: PageProps<"/catalog/[database]/[table]">) {
  return (
    <>
      <Link href="/catalog" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Catálogo
      </Link>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <DatasetDetail params={props.params} />
      </Suspense>
    </>
  );
}
