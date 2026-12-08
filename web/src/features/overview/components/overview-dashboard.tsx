import { IfAllowed } from "@/components/if-allowed";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { AlertTriangle, ArrowUpRight, Clock3, GitCompareArrows, Route } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Panel } from "@/components/dashboard/panel";
import { StatTile } from "@/components/dashboard/stat-tile";
import { StatusPill } from "@/components/dashboard/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RunStatusBadge } from "@/features/pipelines/components/run-status-badge";
import { runOutcome } from "@/features/pipelines/domain";
import type { RunRow } from "@/features/pipelines/server/queries";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

import { getOverviewStats, runActivity } from "../server/queries";
import { OverviewActivityChart, type ActivityPoint } from "./overview-activity-chart";

const metricsLayout = "grid gap-3 sm:grid-cols-3";
const detailsLayout = "grid gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]";

function showNumber(value: number | null) {
  return value === null ? "—" : formatNumber(value);
}

function windowHint(value: number | null, hasRecentRuns: boolean, description: string) {
  if (!hasRecentRuns) return "Sin barridos en los últimos 30 días";
  return value === null ? "Datos incompletos en los últimos 30 días" : description;
}

export function OverviewIntro({ activity }: { activity: ReactNode }) {
  return (
    <section
      aria-labelledby="overview-title"
      className="grid min-w-0 items-center gap-7 xl:min-h-72 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] xl:gap-9"
    >
      <div className="overview-intro flex flex-col items-start gap-4 sm:gap-5">
        <h1
          id="overview-title"
          className="text-[clamp(2.65rem,5.2vw,4.75rem)] leading-[0.99] font-semibold tracking-[-0.055em] text-balance"
        >
          Actividad de ingesta
        </h1>
        <p className="max-w-[38ch] text-base leading-relaxed text-muted-foreground">
          Revisa los cambios de la red y los resultados de cada barrido.
        </p>
        <IfAllowed permission={VIEW_PERMISSIONS.pipelines}>
          <Link
            href="/pipelines"
            className={cn(buttonVariants({ size: "lg" }), "h-10 rounded-full px-4.5 motion-reduce:transition-none")}
          >
            Ver ejecuciones <ArrowUpRight data-icon="inline-end" aria-hidden />
          </Link>
        </IfAllowed>
      </div>
      <section
        aria-labelledby="run-activity-title"
        className="overview-activity beam relative grid min-h-63 min-w-0 content-start gap-3 overflow-hidden rounded-2xl border border-activity-line bg-activity p-4 text-activity-foreground sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="run-activity-title" className="text-base font-medium tracking-tight">
            Actividad por barrido
          </h2>
          <IfAllowed permission={VIEW_PERMISSIONS.monitoring}>
            <Link
              href="/monitoring"
              className="flex items-center gap-1 rounded-sm text-xs text-activity-muted hover:text-activity-foreground focus-visible:outline-2 focus-visible:outline-activity-changes"
            >
              Monitoreo <ArrowUpRight className="size-3.5" aria-hidden />
            </Link>
          </IfAllowed>
        </div>
        {activity}
      </section>
    </section>
  );
}

function LatestRun({ run }: { run: RunRow | undefined }) {
  const processed = run?.stats.routesProcessed;
  const enqueued = run?.stats.routesEnqueued;

  return (
    <Panel
      id="latest-run-title"
      title="Último barrido"
      description={run ? <time dateTime={run.startedAt.toISOString()}>{formatDateTime(run.startedAt)}</time> : "Sin ejecuciones todavía"}
    >
      {run ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <RunStatusBadge status={runOutcome(run)} />
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock3 className="size-3.5" aria-hidden />
              {formatDuration(run.startedAt, run.finishedAt)}
            </span>
          </div>
          <div className="flex flex-col gap-2.5 rounded-xl border bg-muted/35 p-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-1 text-sm">
              <span className="text-muted-foreground">Recorridos procesados</span>
              <span className="font-medium tabular-nums">
                {showNumber(processed ?? null)} / {showNumber(enqueued ?? null)}
              </span>
            </div>
            {processed !== undefined && enqueued !== undefined && enqueued > 0 ? (
              <progress
                aria-label="Recorridos procesados"
                className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-border [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-border [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary"
                value={processed}
                max={enqueued}
              />
            ) : null}
          </div>
        </div>
      ) : (
        <IfAllowed permission={VIEW_PERMISSIONS.pipelines}>
          <Link className="w-fit rounded-sm text-sm font-medium underline underline-offset-4" href="/pipelines">
            Ir a Pipelines
          </Link>
        </IfAllowed>
      )}
    </Panel>
  );
}

function RecentActivity({ runs }: { runs: RunRow[] }) {
  return (
    <Panel
      id="recent-activity-title"
      title="Ejecuciones recientes"
      actions={
        <IfAllowed permission={VIEW_PERMISSIONS.pipelines}>
          <Link
            href="/pipelines"
            className="flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Ver todas <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        </IfAllowed>
      }
    >
      {runs.length > 0 ? (
        <ul>
          {runs.map((run) => (
            <li
              key={run.id}
              className="relative flex items-start justify-between gap-3 py-2.5 pl-6 before:absolute before:inset-y-0 before:left-[4.5px] before:w-px before:bg-border first:before:top-4 last:before:bottom-auto last:before:h-4"
            >
              <span
                aria-hidden
                className="absolute top-4 left-0 size-2.5 rounded-full border-2 border-foreground bg-card"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium [overflow-wrap:anywhere]">{run.pipelineName}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  <time dateTime={run.startedAt.toISOString()}>{formatDateTime(run.startedAt)}</time>
                  {run.trigger === "manual" ? " · Manual" : null}
                </p>
              </div>
              <RunStatusBadge status={runOutcome(run)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          Las ejecuciones aparecerán aquí después del primer barrido diario.
        </p>
      )}
    </Panel>
  );
}

export async function OverviewActivity() {
  const overview = await getOverviewStats();
  const points: ActivityPoint[] = (overview?.recentRuns ?? []).toReversed().map(({ startedAt, stats }) => ({
    label: formatDateTime(startedAt),
    ...runActivity(stats),
  }));
  const hasActivity = points.some(({ changes, errors }) => changes !== null || errors !== null);

  return hasActivity ? <OverviewActivityChart points={points} /> : (
    <p className="grid min-h-42 content-center rounded-lg border border-dashed border-activity-line px-4 text-sm text-activity-muted">
      {overview ? "Sin resultados de barridos para graficar." : "Actividad de barridos no disponible."}
    </p>
  );
}

export async function OverviewDashboard() {
  const overview = await getOverviewStats();
  if (!overview) {
    return (
      <Panel>
        <p className="pt-5 text-sm text-muted-foreground">Historial de barridos no disponible.</p>
      </Panel>
    );
  }
  const {
    recentRuns,
    lastFullRun,
    routesListed,
    changesLast30Days,
    errorsLast30Days,
    hasRecentRuns,
    publishedAt,
    lastCompletedAt,
    isStale,
  } = overview;
  const metrics = [
    {
      label: "Recorridos listados",
      value: routesListed,
      hint: routesListed === null ? "Conteo no disponible" : "Según el último barrido",
      icon: Route,
      alert: false,
    },
    {
      label: "Cambios detectados",
      value: changesLast30Days,
      hint: windowHint(changesLast30Days, hasRecentRuns, "Nuevos o modificados en 30 días"),
      icon: GitCompareArrows,
      alert: false,
    },
    {
      label: "Errores de ingesta",
      value: errorsLast30Days,
      hint: windowHint(errorsLast30Days, hasRecentRuns, "Recorridos con error en 30 días"),
      icon: AlertTriangle,
      alert: true,
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {isStale ? <StatusPill tone="caution">Datos desactualizados</StatusPill> : null}
        {lastCompletedAt ? (
          <p>Último barrido finalizado: <time dateTime={lastCompletedAt.toISOString()}>{formatDateTime(lastCompletedAt)}</time></p>
        ) : <p>Sin barridos finalizados.</p>}
        {publishedAt ? (
          <p>Historial publicado: <time dateTime={publishedAt.toISOString()}>{formatDateTime(publishedAt)}</time></p>
        ) : null}
      </div>
      <dl aria-label="Indicadores de ingesta" className={metricsLayout}>
        {metrics.map(({ label, value, hint, icon, alert }) => (
          <StatTile
            key={label}
            label={label}
            value={showNumber(value)}
            hint={hint}
            icon={icon}
            alert={alert && (value ?? 0) > 0}
          />
        ))}
      </dl>
      <div className={detailsLayout}>
        <RecentActivity runs={recentRuns.slice(0, 4)} />
        <LatestRun run={lastFullRun} />
      </div>
    </div>
  );
}

export function OverviewDashboardSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <div className={metricsLayout}>
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className="h-36 w-full rounded-2xl" />
        ))}
      </div>
      <div className={detailsLayout}>
        <Skeleton className="h-60 w-full rounded-2xl" />
        <Skeleton className="h-60 w-full rounded-2xl" />
      </div>
    </div>
  );
}
