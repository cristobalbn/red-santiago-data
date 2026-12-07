import { ArrowLeft, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { MaybeLink } from "@/components/maybe-link";
import { Panel } from "@/components/dashboard/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { RouteSign } from "@/features/network/components/route-sign";
import { StopMap } from "@/features/network/components/stop-map";
import { getStopPage } from "@/features/network/server/queries";
import { safeDecode } from "@/lib/safe-decode";
import { hasPermission, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { can, getCurrentUser } from "@/server/auth/session";

export async function generateMetadata(props: PageProps<"/stops/[code]">): Promise<Metadata> {
  const { code } = await props.params;
  return { title: `Paradero ${safeDecode(code)}` };
}

async function StopView({ params }: { params: PageProps<"/stops/[code]">["params"] }) {
  const { code } = await params;
  const [stop, user] = await Promise.all([getStopPage(safeDecode(code)), getCurrentUser()]);
  const canOpenRoutes = await can(VIEW_PERMISSIONS.routes);
  if (!stop) notFound();
  const title = stop.name ?? stop.code;
  const back = user && hasPermission(user.permissions, VIEW_PERMISSIONS.network)
    ? { href: "/network", label: "Análisis de la red" }
    : { href: "/routes", label: "Recorridos" };

  return (
    <>
      <Link
        href={back.href}
        className="group/back -mb-2 inline-flex w-fit items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-sm text-muted-foreground shadow-surface transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4 transition-transform group-hover/back:-translate-x-0.5 motion-reduce:transition-none" aria-hidden /> {back.label}
      </Link>
      <header className="flex flex-col gap-2 border-b pb-6">
        <h1 className="flex items-center gap-3 text-[clamp(1.5rem,3vw,2.25rem)] leading-tight font-semibold tracking-[-0.035em] text-balance">
          <MapPin className="size-7 shrink-0 text-identity-accent" aria-hidden />
          {title}
        </h1>
        <p className="text-[0.9375rem] text-muted-foreground">
          <span className="font-mono">{stop.code}</span>
          {[stop.comuna, stop.axis].filter(Boolean).map((part) => ` · ${part}`)}
        </p>
      </header>
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section aria-label="Mapa del paradero" className="overflow-hidden rounded-2xl border border-board-line bg-board shadow-raised">
          <StopMap lon={stop.lon} lat={stop.lat} name={title} />
        </section>
        <Panel
          id="stop-routes"
          title={`${stop.routes.length} ${stop.routes.length === 1 ? "recorrido pasa" : "recorridos pasan"} por aquí`}
          description={canOpenRoutes ? "Haz clic en un recorrido para ver su trazado completo." : undefined}
        >
          <ul className="grid gap-2 sm:grid-cols-2">
            {stop.routes.map((route) => (
              <li key={route.code}>
                <MaybeLink
                  enabled={canOpenRoutes}
                  href={`/routes/${encodeURIComponent(route.code)}`}
                  className="flex h-full items-start gap-3 rounded-xl border p-3 outline-none hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/25 motion-safe:transition-colors"
                >
                  <RouteSign code={route.code} color={route.color} size="sm" />
                  <span className="min-w-0 text-sm">
                    {route.destinations.map((d) => (
                      <span key={d.direction} className="block truncate">
                        <span className="text-xs text-muted-foreground">{d.direction === "ida" ? "Ida" : "Regreso"} </span>
                        {d.destination ?? "—"}
                      </span>
                    ))}
                    <span className="block truncate text-xs text-muted-foreground">{route.operator ?? "Sin operador"}</span>
                  </span>
                </MaybeLink>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}

export default function StopPageRoute(props: PageProps<"/stops/[code]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <StopView params={props.params} />
    </Suspense>
  );
}
