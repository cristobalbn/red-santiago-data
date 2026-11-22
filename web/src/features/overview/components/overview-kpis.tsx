import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { RunStatusBadge } from "@/features/pipelines/components/run-status-badge";
import { getOverviewStats } from "@/features/pipelines/server/queries";
import { formatDateTime, formatNumber } from "@/lib/format";

function Kpi({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{description}</CardDescription>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="text-3xl font-semibold tabular-nums">{children}</CardContent>
    </Card>
  );
}

export async function OverviewKpis() {
  const stats = await getOverviewStats();
  const last = stats.lastRun;

  return (
    <>
      <Kpi title="Recorridos" description="Publicados en el último barrido">
        {stats.routesListed === null ? "—" : formatNumber(stats.routesListed)}
      </Kpi>
      <Kpi title="Cambios detectados" description="Nuevos o modificados, últimos 30 días">
        {formatNumber(stats.changesLast30Days)}
      </Kpi>
      <Kpi title="Errores de ingesta" description="Recorridos con error, últimos 30 días">
        {formatNumber(stats.errorsLast30Days)}
      </Kpi>
      <Kpi title="Último barrido" description={last ? formatDateTime(last.startedAt) : "Sin ejecuciones aún"}>
        {last ? <RunStatusBadge status={last.status} /> : "—"}
      </Kpi>
    </>
  );
}

export function OverviewKpisSkeleton() {
  return Array.from({ length: 4 }, (_, i) => (
    <Card key={i}>
      <CardHeader>
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-5 w-24" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-8 w-20" />
      </CardContent>
    </Card>
  ));
}
