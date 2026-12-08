import { ArrowLeft, ArrowLeftRight } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Panel } from "@/components/dashboard/panel";
import { StatusPill } from "@/components/dashboard/status-pill";
import { Arrived, Carried, Shared } from "@/components/shared-element";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DAY_TYPES, DIRECTION_LABEL } from "@/features/network/domain";
import { RouteExplorer } from "@/features/network/components/route-explorer";
import { RouteSign } from "@/features/network/components/route-sign";
import { getRouteDetail, type RouteDetail } from "@/features/network/server/queries";
import { safeDecode } from "@/lib/safe-decode";

const CHANGE_LABELS: [keyof RouteDetail["changes"][number], string][] = [
  ["stops", "Paraderos"],
  ["shape", "Trazado"],
  ["schedule", "Horarios"],
  ["operator", "Operador"],
];

function Schedules({ route }: { route: RouteDetail }) {
  const directions = route.directions.map((d) => d.direction);
  const find = (direction: string, dayType: string) =>
    route.schedules.filter((s) => s.direction === direction && s.dayType === dayType);
  const dayTypes = [
    ...DAY_TYPES,
    ...[...new Set(route.schedules.map((s) => s.dayType))]
      .filter((id) => !DAY_TYPES.some((d) => d.id === id))
      .map((id) => ({ id, label: route.schedules.find((s) => s.dayType === id)?.dayTypeRaw ?? id })),
  ];

  return (
    <Panel id="schedules" flush title="Horarios de servicio" description="Primera y última salida publicadas para cada sentido.">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Día</TableHead>
            {directions.map((direction) => (
              <TableHead key={direction}>{DIRECTION_LABEL[direction] ?? direction}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {dayTypes.map(({ id, label }) => (
            <TableRow key={id}>
              <TableCell className="font-medium">{label}</TableCell>
              {directions.map((direction) => {
                const windows = find(direction, id);
                return (
                  <TableCell key={direction} className="tabular-nums">
                    {windows.length ? (
                      windows.map((w, i) => (
                        <div key={i}>
                          {w.start ?? "?"} <span className="text-muted-foreground">a</span> {w.end ?? "?"}
                        </div>
                      ))
                    ) : (
                      <span className="text-muted-foreground">Sin servicio</span>
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}

function History({ route }: { route: RouteDetail }) {
  return (
    <Panel id="history" title="Historial de versiones" description="Cada vez que red.cl publicó un cambio en este recorrido.">
      {route.changes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin versiones registradas en Gold.</p>
      ) : (
        <ol className="flex flex-col">
          {route.changes.map((change, i) => {
            const what = CHANGE_LABELS.filter(([key]) => change[key]).map(([, label]) => label);
            return (
              <li key={`${change.date}-${i}`} className="group relative flex gap-4 pb-4 pl-6 last:pb-0">
                <span aria-hidden className="absolute top-1.5 bottom-0 left-[4.5px] w-px bg-border group-last:hidden" />
                <span aria-hidden className="absolute top-1.5 left-0 size-2.5 rounded-full border-2 border-identity-accent bg-card" />
                <div className="flex flex-col gap-1.5">
                  <time dateTime={change.date} className="text-sm font-medium tabular-nums">{change.date}</time>
                  <div className="flex flex-wrap gap-1.5">
                    {change.type === "new" ? (
                      <StatusPill tone="positive">Primera versión observada</StatusPill>
                    ) : what.length ? (
                      what.map((label) => (
                        <StatusPill key={label} tone="caution">
                          Cambió {label.toLowerCase()}
                        </StatusPill>
                      ))
                    ) : (
                      <StatusPill tone="neutral">Cambio menor</StatusPill>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

export async function generateMetadata(props: PageProps<"/routes/[code]">): Promise<Metadata> {
  const { code } = await props.params;
  return { title: `Recorrido ${safeDecode(code)}` };
}

async function RouteView({ params }: { params: PageProps<"/routes/[code]">["params"] }) {
  const { code } = await params;
  const route = await getRouteDetail(safeDecode(code));
  if (!route) notFound();

  const ida = route.directions.find((d) => d.direction === "ida");
  const regreso = route.directions.find((d) => d.direction === "regreso");

  return (
    <>
      <header className="flex flex-col border-b pb-6">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
          <Shared name={`route-${route.code}`}>
            <RouteSign code={route.code} color={route.color} size="lg" />
          </Shared>
          <Arrived />
          <div className="min-w-0 space-y-1.5">
            <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[clamp(1.5rem,3vw,2.25rem)] leading-tight font-semibold tracking-[-0.035em] text-balance">
              <span>{regreso?.destination ?? ida?.destination ?? route.code}</span>
              {ida && regreso ? (
                <>
                  <ArrowLeftRight className="size-6 shrink-0 text-identity-accent" aria-label="y" />
                  <span>{ida.destination ?? "—"}</span>
                </>
              ) : null}
            </h1>
            <p className="text-[0.9375rem] text-muted-foreground">
              Operado por <span className="font-medium text-foreground">{route.operator ?? "operador desconocido"}</span>
              {route.validFrom ? ` · versión vigente desde ${route.validFrom}` : null}
            </p>
          </div>
        </div>
      </header>
      {route.listed ? null : (
        <p role="note" className="rounded-2xl border border-dashed bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          red.cl ya no publica este recorrido: se muestra su última versión conocida.
        </p>
      )}
      <RouteExplorer route={route} />
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Schedules route={route} />
        <History route={route} />
      </div>
    </>
  );
}

export default function RoutePage(props: PageProps<"/routes/[code]">) {
  return (
    <>
      <Link
        href="/routes"
        className="group/back -mb-2 inline-flex w-fit items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-sm text-muted-foreground shadow-surface transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4 transition-transform group-hover/back:-translate-x-0.5 motion-reduce:transition-none" aria-hidden /> Recorridos
      </Link>
      <Suspense
        fallback={
          <div aria-busy="true" className="flex flex-col gap-3">
            <div className="flex h-20 items-start">
              <Carried fallback={<Skeleton className="h-16 w-24 rounded-xl" />} />
            </div>
            <Skeleton className="h-36 rounded-2xl" />
            <Skeleton className="h-[34rem] rounded-2xl" />
          </div>
        }
      >
        <RouteView params={props.params} />
      </Suspense>
    </>
  );
}
