import { Route } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";

import { operatorMetrics, routeMetrics, routeZone, stopMetrics, weeklyBoardings } from "../../demo";
import { listNetworkRoutes, listOperatorsForAnalysis, listScheduleWindows, listStopsForAnalysis } from "../../server/queries";
import { DemoNotice } from "./demo-notice";
import { OperatorsAnalysis } from "./operators-analysis";
import { RoutesAnalysis } from "./routes-analysis";
import { StopsAnalysis } from "./stops-analysis";
import { TimesAnalysis } from "./times-analysis";

function NoData() {
  return (
    <EmptyState
      icon={Route}
      title="Aún no hay datos de la red"
      description="La red aparecerá cuando el pipeline diario publique su primera versión."
    />
  );
}

export async function StopsTab() {
  const stops = await listStopsForAnalysis();
  if (stops.length === 0) return <NoData />;
  return (
    <>
      <DemoNotice real="Los paraderos, sus comunas y los recorridos que pasan por ellos" />
      <StopsAnalysis stops={stopMetrics(stops)} weekly={weeklyBoardings()} />
    </>
  );
}

export async function RoutesTab() {
  const routes = await listNetworkRoutes(VIEW_PERMISSIONS.network);
  if (routes.length === 0) return <NoData />;
  return (
    <>
      <DemoNotice real="Los recorridos, sus empresas, largos y paraderos" />
      <RoutesAnalysis routes={routeMetrics(routes)} />
    </>
  );
}

export async function OperatorsTab() {
  const operators = await listOperatorsForAnalysis();
  if (operators.length === 0) return <NoData />;
  return (
    <>
      <DemoNotice real="Las empresas, sus colores, recorridos y kilómetros" />
      <OperatorsAnalysis operators={operatorMetrics(operators)} />
    </>
  );
}

export async function TimesTab() {
  const [schedules, routes] = await Promise.all([listScheduleWindows(), listNetworkRoutes(VIEW_PERMISSIONS.network)]);
  if (schedules.length === 0) return <NoData />;
  const zones = [...new Set(routes.map((r) => routeZone(r.code)))].sort((a, b) =>
    a === "Troncal" ? -1 : b === "Troncal" ? 1 : a.localeCompare(b),
  );
  return (
    <>
      <DemoNotice real="Los horarios de primera y última salida" />
      <TimesAnalysis schedules={schedules} zones={zones} />
    </>
  );
}

export function TabSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <Skeleton className="h-14 rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-36 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-96 rounded-2xl" />
    </div>
  );
}
