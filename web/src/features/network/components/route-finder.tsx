"use client";

import { ArrowRight, Download, Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useMemo, useState } from "react";

import { Segmented } from "@/components/dashboard/segmented";
import { Shared, SharedLink } from "@/components/shared-element";
import { StatusPill } from "@/components/dashboard/status-pill";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

import { formatKm } from "../domain";
import { buildExportUrl, buildNetworkSearchParams, parseNetworkFilters } from "../filters";
import type { RouteListItem } from "../server/queries";
import { RouteSign } from "./route-sign";

const SORTS = [
  { id: "code", label: "Código" },
  { id: "length", label: "Más largos" },
  { id: "stops", label: "Más paraderos" },
] as const;

type Sort = (typeof SORTS)[number]["id"];

const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function RouteFinder({ routes }: { routes: RouteListItem[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlFilters = parseNetworkFilters(searchParams);

  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("code");
  const deferredQuery = useDeferredValue(query);

  const operator = urlFilters.operator ?? "";
  const comuna = urlFilters.comuna ?? "";

  const updateUrlFilters = (patch: { operator?: string | null; comuna?: string | null }) => {
    const next = {
      operator: patch.operator !== undefined ? patch.operator : urlFilters.operator,
      comuna: patch.comuna !== undefined ? patch.comuna : urlFilters.comuna,
    };
    const params = buildNetworkSearchParams(next, new URLSearchParams(searchParams.toString()));
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const operators = useMemo(() => [...new Set(routes.map((r) => r.operator ?? "Sin operador"))].sort(), [routes]);
  const comunas = useMemo(() => [...new Set(routes.flatMap((r) => r.comunas))].sort((a, b) => a.localeCompare(b, "es")), [routes]);

  const results = useMemo(() => {
    const q = normalize(deferredQuery.trim());
    const filtered = routes.filter((route) => {
      if (operator && (route.operator ?? "Sin operador") !== operator) return false;
      if (comuna && !route.comunas.includes(comuna)) return false;
      if (!q) return true;
      return (
        normalize(route.code).includes(q) ||
        route.destinations.some((d) => normalize(d.destination ?? "").includes(q)) ||
        route.comunas.some((c) => normalize(c).includes(q))
      );
    });
    if (sort === "length") return filtered.toSorted((a, b) => b.meters - a.meters);
    if (sort === "stops") return filtered.toSorted((a, b) => b.stops - a.stops);
    return filtered;
  }, [routes, deferredQuery, operator, comuna, sort]);

  const filtering = Boolean(query || operator || comuna);
  const clear = () => {
    setQuery("");
    updateUrlFilters({ operator: null, comuna: null });
  };
  const exportHref = buildExportUrl(
    "finder",
    { operator: operator || null, comuna: comuna || null },
    { q: deferredQuery.trim() || null },
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-14 z-10 -mx-1 flex flex-col gap-3 rounded-2xl border bg-card/85 p-3 shadow-surface backdrop-blur-xl sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Buscar recorrido</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Busca por código, destino o comuna (p. ej. 101, Maipú, Metro Las Rejas)"
              className="h-10 pl-9"
              autoComplete="off"
            />
          </label>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <label className="min-w-0">
              <span className="sr-only">Empresa operadora</span>
              <NativeSelect value={operator} onChange={(event) => updateUrlFilters({ operator: event.target.value || null })} className="h-10 w-full sm:w-52">
                <option value="">Todas las empresas</option>
                {operators.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="min-w-0">
              <span className="sr-only">Comuna</span>
              <NativeSelect value={comuna} onChange={(event) => updateUrlFilters({ comuna: event.target.value || null })} className="h-10 w-full sm:w-48">
                <option value="">Todas las comunas</option>
                {comunas.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            <span className="font-medium text-foreground tabular-nums">{formatNumber(results.length)}</span> de{" "}
            {formatNumber(routes.length)} recorridos
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {filtering ? (
              <Button type="button" variant="ghost" size="sm" onClick={clear}>
                <X aria-hidden /> Limpiar filtros
              </Button>
            ) : null}
            <Segmented label="Ordenar" options={SORTS} value={sort} onChange={setSort} />
            {results.length > 0 ? (
              <a
                href={exportHref}
                download
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                <Download aria-hidden /> CSV
              </a>
            ) : null}
          </div>
        </div>
      </div>

      {results.length === 0 ? (
        <div className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-8 text-center">
          <p className="font-semibold">Ningún recorrido coincide</p>
          <p className="max-w-sm text-sm text-muted-foreground">Prueba con otro código, destino o comuna, o quita los filtros.</p>
          <Button type="button" variant="outline" onClick={clear}>
            Limpiar filtros
          </Button>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {results.map((route) => (
            <li key={route.code} className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
              <SharedLink
                href={`/routes/${encodeURIComponent(route.code)}`}
                carry={
                  <Shared name={`route-${route.code}`}>
                    <RouteSign code={route.code} color={route.color} size="lg" />
                  </Shared>
                }
                className="group/route flex h-full flex-col gap-4 rounded-2xl border bg-card p-4 shadow-surface transition-[border-color,box-shadow,transform] duration-(--duration-base) ease-(--ease-out-soft) hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-raised focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex items-center gap-2">
                    <Shared name={`route-${route.code}`}>
                      <RouteSign code={route.code} color={route.color} />
                    </Shared>
                    {route.listed ? null : <StatusPill tone="neutral">Dado de baja</StatusPill>}
                  </span>
                  <ArrowRight
                    aria-hidden
                    className="mt-1 size-4 text-muted-foreground transition-transform duration-(--duration-base) group-hover/route:translate-x-0.5 group-hover/route:text-foreground motion-reduce:transition-none"
                  />
                </div>
                <div className="flex flex-col gap-1.5 text-sm">
                  {route.destinations.length ? (
                    route.destinations.map((d) => (
                      <p key={d.direction} className="flex min-w-0 items-baseline gap-2">
                        <span className="w-14 shrink-0 text-xs text-muted-foreground">{d.direction === "ida" ? "Ida" : "Regreso"}</span>
                        <span className="truncate font-medium">{d.destination ?? "—"}</span>
                      </p>
                    ))
                  ) : (
                    <p className="text-muted-foreground">Sin sentidos publicados</p>
                  )}
                </div>
                <div className="mt-auto flex items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
                  <span className="truncate">{route.operator ?? "Sin operador"}</span>
                  <span className="shrink-0 tabular-nums">
                    {formatKm(route.meters)} · {formatNumber(route.stops)} paraderos
                  </span>
                </div>
              </SharedLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
