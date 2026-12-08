"use client";

import type { GeoJSONSource, Map as MapLibreMap, Marker, Popup } from "maplibre-gl";
import { Pause, Play, RotateCcw, Search } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { StatTile } from "@/components/dashboard/stat-tile";
import { Segmented } from "@/components/dashboard/segmented";
import { MapCanvas } from "@/components/map/map-canvas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatNumber } from "@/lib/format";
import { animate, easeOut, prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { comunaRuns, cumulativeDistances, formatKm, type LonLat, pointAlong, stopOffsets } from "../domain";
import type { RouteDetail } from "../server/queries";
import { trail } from "../trail";
import { StopSpacingChart } from "./route-charts";
import { stopPopup } from "./stop-popup";

const RIDE_MS_PER_KM = 900; // a 25 km route takes ~22 s to ride on screen
const REVEAL_MS = 1100;
const TRAIL_LAYERS = ["route-glow", "route-line"];

function paintTrail(map: MapLibreMap, gradient: unknown[]) {
  for (const layer of TRAIL_LAYERS) {
    if (map.getLayer(layer)) map.setPaintProperty(layer, "line-gradient", gradient as never);
  }
}

function bounds(paths: LonLat[][]): [LonLat, LonLat] | null {
  const points = paths.flat();
  if (points.length === 0) return null;
  let [minLon, minLat] = points[0];
  let [maxLon, maxLat] = points[0];
  for (const [lon, lat] of points) {
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  return [[minLon, minLat], [maxLon, maxLat]];
}

function lineFeature(path: LonLat[]) {
  return { type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: path } };
}

function terminalElement(label: string, tone: "start" | "end") {
  const element = document.createElement("div");
  element.className = cn(
    "grid size-7 place-items-center rounded-full border-2 text-[0.6875rem] font-bold shadow-lg",
    tone === "start" ? "border-board bg-white text-black" : "border-white bg-signal text-board",
  );
  element.textContent = label;
  element.setAttribute("aria-hidden", "true");
  return element;
}

/** A marker that pulses; the CSS keeps it still with reduced motion. */
function beaconElement(className: string) {
  const element = document.createElement("div");
  element.className = className;
  element.setAttribute("aria-hidden", "true");
  return element;
}

export function RouteExplorer({ route }: { route: RouteDetail }) {
  const color = route.color ?? "#ff5265";
  const [directionId, setDirectionId] = useState(route.directions[0]?.direction ?? "ida");
  const [active, setActive] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);

  const mapRef = useRef<MapLibreMap | null>(null);
  const libRef = useRef<typeof import("maplibre-gl") | null>(null);
  const markers = useRef<Marker[]>([]);
  const bus = useRef<Marker | null>(null);
  const popup = useRef<Popup | null>(null);
  const frame = useRef<number | null>(null);
  const beacon = useRef<Marker | null>(null);
  const endReveal = useRef<(() => void) | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const direction = route.directions.find((d) => d.direction === directionId) ?? route.directions[0];
  const other = route.directions.find((d) => d.direction !== direction?.direction);

  const geometry = useMemo(() => {
    const path = direction?.path ?? [];
    const cumulative = cumulativeDistances(path);
    const stops = direction?.stops ?? [];
    const offsets = stopOffsets(
      path,
      cumulative,
      stops.map((s) => (s.lon !== null && s.lat !== null ? ([s.lon, s.lat] as LonLat) : null)),
    );
    return { path, cumulative, total: cumulative[cumulative.length - 1] ?? 0, stops, offsets };
  }, [direction]);

  const currentStopIndex = useMemo(() => {
    if (progress <= 0) return null;
    const position = progress * geometry.total;
    let index: number | null = null;
    geometry.offsets.forEach((offset, i) => {
      if (offset !== null && offset <= position + 1) index = i;
    });
    return index;
  }, [progress, geometry]);

  const stats = useMemo(() => {
    const stops = geometry.stops;
    const transfers = stops.filter((s) => s.transfers.length > 0).length;
    const gaps = geometry.offsets.flatMap((offset, i) => {
      const previous = geometry.offsets[i - 1];
      return i > 0 && offset !== null && previous !== null && previous !== undefined ? [offset - previous] : [];
    });
    return {
      comunas: comunaRuns(stops.map((s) => s.comuna)),
      distinctComunas: new Set(stops.map((s) => s.comuna).filter(Boolean)).size,
      transfers,
      avgGap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0,
      gaps,
    };
  }, [geometry]);

  // ---------------------------------------------------------------- map drawing

  const stopFeatures = useCallback(
    () => ({
      type: "FeatureCollection" as const,
      features: geometry.stops.flatMap((stop, index) =>
        stop.lon !== null && stop.lat !== null
          ? [{
              type: "Feature" as const,
              id: index,
              properties: { index, code: stop.code ?? "", transfers: stop.transfers.length },
              geometry: { type: "Point" as const, coordinates: [stop.lon, stop.lat] },
            }]
          : [],
      ),
    }),
    [geometry],
  );

  const reveal = useCallback((map: MapLibreMap) => {
    endReveal.current?.();
    if (prefersReducedMotion()) {
      paintTrail(map, trail(color, null));
      return;
    }
    endReveal.current = animate(REVEAL_MS, (t) => paintTrail(map, trail(color, t < 1 ? easeOut(t) : null, 0)));
  }, [color]);

  const draw = useCallback(() => {
    const map = mapRef.current;
    const maplibre = libRef.current;
    if (!map || !maplibre || !map.getSource("route")) return;
    (map.getSource("route") as GeoJSONSource).setData(lineFeature(geometry.path));
    (map.getSource("route-other") as GeoJSONSource).setData(lineFeature(other?.path ?? []));
    (map.getSource("stops") as GeoJSONSource).setData(stopFeatures());

    markers.current.forEach((marker) => marker.remove());
    markers.current = [];
    const first = geometry.path[0];
    const last = geometry.path[geometry.path.length - 1];
    if (first) markers.current.push(new maplibre.Marker({ element: terminalElement("A", "start") }).setLngLat(first).addTo(map));
    if (last) markers.current.push(new maplibre.Marker({ element: terminalElement("B", "end") }).setLngLat(last).addTo(map));

    const box = bounds([geometry.path]);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    map.resize();
    // Leave room for the ride controls at the bottom.
    if (box) map.fitBounds(box, { padding: { top: 48, right: 48, bottom: 104, left: 48 }, duration: reduceMotion ? 0 : 700 });
    reveal(map);
  }, [geometry, other, stopFeatures, reveal]);

  const drawRef = useRef(draw);
  useEffect(() => {
    drawRef.current = draw;
  }, [draw]);

  const onReady = useCallback(
    (map: MapLibreMap, maplibre: typeof import("maplibre-gl")) => {
      mapRef.current = map;
      libRef.current = maplibre;
      map.addSource("route-other", { type: "geojson", data: lineFeature([]) });
      map.addSource("route", { type: "geojson", data: lineFeature([]), lineMetrics: true });
      map.addSource("stops", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "route-other",
        type: "line",
        source: "route-other",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#8f8f8f", "line-width": 2, "line-opacity": 0.45, "line-dasharray": [1.5, 2] },
      });
      map.addLayer({
        id: "route-casing",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#000", "line-width": 9, "line-opacity": 0.55 },
      });
      map.addLayer({
        id: "route-glow",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-width": 16, "line-blur": 12, "line-opacity": 0.6, "line-gradient": trail(color, 0, 0) as never },
      });
      map.addLayer({
        id: "route-line",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-width": 5, "line-gradient": trail(color, 0, 0) as never },
      });
      map.addLayer({
        id: "stops",
        type: "circle",
        source: "stops",
        paint: {
          // MapLibre only accepts "zoom" at the top level of an expression.
          "circle-radius": [
            "interpolate", ["linear"], ["zoom"],
            11, ["case", ["boolean", ["feature-state", "active"], false], 7, 3.25],
            15, ["case", ["boolean", ["feature-state", "active"], false], 10, 6],
          ],
          "circle-color": ["case", ["boolean", ["feature-state", "active"], false], "#ff5265", ["boolean", ["feature-state", "passed"], false], color, "#ffffff"],
          "circle-stroke-color": ["case", ["boolean", ["feature-state", "passed"], false], "#ffffff", "#101011"],
          "circle-stroke-width": ["case", ["boolean", ["feature-state", "active"], false], 3, 1.75],
        },
      });
      map.on("click", "stops", (event) => {
        const index = Number(event.features?.[0]?.properties?.index);
        if (Number.isFinite(index)) setActive(index);
      });
      map.on("mouseenter", "stops", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "stops", () => (map.getCanvas().style.cursor = ""));
      drawRef.current();
      return () => {
        if (frame.current) cancelAnimationFrame(frame.current);
        endReveal.current?.();
      };
    },
    // The map is created once; later changes go through `draw`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Redraw whenever the selected direction (and so `draw`) changes.
  useEffect(() => {
    draw();
  }, [draw]);

  /** Switching direction stops any ride in progress and clears the selection. */
  const changeDirection = (next: string) => {
    if (frame.current) cancelAnimationFrame(frame.current);
    bus.current?.remove();
    bus.current = null;
    popup.current?.remove();
    setPlaying(false);
    setProgress(0);
    setActive(null);
    setDirectionId(next);
  };

  // Highlight the active stop on the map, move there and open its popup.
  useEffect(() => {
    const map = mapRef.current;
    const maplibre = libRef.current;
    if (!map || !map.getSource("stops")) return;
    map.removeFeatureState({ source: "stops" });
    beacon.current?.remove();
    beacon.current = null;
    if (active === null) return;
    map.setFeatureState({ source: "stops", id: active }, { active: true });
    const stop = geometry.stops[active];
    if (!stop || stop.lon === null || stop.lat === null || !maplibre) return;
    beacon.current = new maplibre.Marker({ element: beaconElement("map-beacon") }).setLngLat([stop.lon, stop.lat]).addTo(map);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    map.easeTo({ center: [stop.lon, stop.lat], zoom: Math.max(map.getZoom(), 14.5), duration: reduceMotion ? 0 : 600 });
    popup.current?.remove();
    const lngLat: LonLat = [stop.lon, stop.lat];
    let stale = false;
    if (stop.code) {
      void stopPopup(stop.code, { currentRoute: route.code, linkRoutes: true }).then((content) => {
        // A newer selection (or a re-run of this effect) supersedes this response.
        if (stale) return;
        popup.current?.remove();
        popup.current = new maplibre.Popup({ maxWidth: "300px", className: "board-popup", offset: 12, focusAfterOpen: false })
          .setLngLat(lngLat)
          .setDOMContent(content)
          .addTo(map);
      });
    }
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
    return () => {
      stale = true;
    };
  }, [active, geometry, route.code]);

  // Mark stops the bus already passed.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getSource("stops")) return;
    geometry.stops.forEach((_, index) => {
      map.setFeatureState({ source: "stops", id: index }, { passed: currentStopIndex !== null && index <= currentStopIndex });
    });
  }, [currentStopIndex, geometry]);

  // ---------------------------------------------------------------- the ride

  const placeBus = useCallback(
    (t: number) => {
      const map = mapRef.current;
      const maplibre = libRef.current;
      if (!map || !maplibre || geometry.path.length < 2) return;
      const position = pointAlong(geometry.path, geometry.cumulative, t * geometry.total);
      if (!bus.current) bus.current = new maplibre.Marker({ element: beaconElement("route-bus") }).setLngLat(position).addTo(map);
      else bus.current.setLngLat(position);
      endReveal.current?.();
      paintTrail(map, trail(color, t > 0 ? t : null));
    },
    [geometry, color],
  );

  // The bus only pulses while it is moving.
  useEffect(() => {
    bus.current?.getElement().toggleAttribute("data-playing", playing);
  }, [playing]);

  const ride = () => {
    if (playing) {
      if (frame.current) cancelAnimationFrame(frame.current);
      setPlaying(false);
      return;
    }
    popup.current?.remove();
    setActive(null);
    const duration = Math.max(8000, (geometry.total / 1000) * RIDE_MS_PER_KM);
    const startAt = progress >= 1 ? 0 : progress;
    const startTime = performance.now() - startAt * duration;
    setPlaying(true);
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      setProgress(t);
      placeBus(t);
      if (t < 1) frame.current = requestAnimationFrame(step);
      else setPlaying(false);
    };
    frame.current = requestAnimationFrame(step);
  };

  const seek = (t: number) => {
    if (frame.current) cancelAnimationFrame(frame.current);
    setPlaying(false);
    setProgress(t);
    placeBus(t);
  };

  const reset = () => {
    seek(0);
    bus.current?.remove();
    bus.current = null;
    if (mapRef.current) paintTrail(mapRef.current, trail(color, null));
  };

  useEffect(() => () => {
    if (frame.current) cancelAnimationFrame(frame.current);
  }, []);

  // ---------------------------------------------------------------- view

  const normalizedFilter = filter.trim().toLowerCase();
  const visibleStops = geometry.stops
    .map((stop, index) => ({ stop, index }))
    .filter(({ stop }) =>
      !normalizedFilter ||
      [stop.name, stop.code, stop.comuna, stop.axis].some((value) => value?.toLowerCase().includes(normalizedFilter)),
    );
  const currentStop = currentStopIndex !== null ? geometry.stops[currentStopIndex] : null;
  const directionOptions = route.directions.map((d) => ({
    id: d.direction,
    label: `${d.direction === "ida" ? "Ida" : "Regreso"} · ${d.destination ?? "—"}`,
  }));

  if (!direction) {
    return <p className="text-sm text-muted-foreground">Este recorrido no tiene sentidos publicados.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Sentido del recorrido" options={directionOptions} value={direction.direction} onChange={changeDirection} />
        <p className="text-sm text-muted-foreground">
          Hacia <span className="font-semibold text-foreground">{direction.destination ?? "—"}</span>
        </p>
      </div>

      <dl aria-label="Datos del sentido" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile className="col-span-2 lg:col-span-1" surface="board" label="Largo" value={formatKm(direction.meters)} hint="Medido sobre el trazado" />
        <StatTile label="Paraderos" value={formatNumber(geometry.stops.length)} hint={`Uno cada ${Math.round(stats.avgGap)} m en promedio`} />
        <StatTile label="Comunas" value={formatNumber(stats.distinctComunas)} hint="Que atraviesa este sentido" />
        <StatTile label="Con combinación" value={formatNumber(stats.transfers)} hint="Paraderos compartidos con otros recorridos" />
        <StatTile label="Versiones" value={formatNumber(route.versionCount)} hint={route.firstSeen ? `Observado desde ${route.firstSeen}` : "Historial en Gold"} />
      </dl>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.65fr)_minmax(20rem,1fr)]">
        <section aria-label="Mapa del recorrido" className="overflow-hidden rounded-2xl border border-board-line bg-board text-board-foreground shadow-raised xl:sticky xl:top-18 xl:self-start">
          <div className="relative">
            <MapCanvas onReady={onReady} className="h-[26rem] sm:h-[34rem]" ariaLabel={`Mapa del recorrido ${route.code} hacia ${direction.destination ?? ""}`} initialZoom={11} />
            <div className="pointer-events-none absolute right-12 bottom-3 left-3 flex flex-col gap-2 sm:bottom-4 sm:left-4">
              <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-board-line bg-board/85 p-2 pr-3 backdrop-blur-md">
                <Button type="button" size="icon" onClick={ride} className="shrink-0 rounded-full bg-board-foreground text-board hover:bg-board-foreground/90" aria-label={playing ? "Pausar el recorrido" : "Recorrer el trazado"}>
                  {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
                </Button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-board-muted" aria-live="polite">
                    {currentStop ? (
                      <>
                        Pasando por <span className="font-medium text-board-foreground">{currentStop.name ?? currentStop.code}</span>
                        {currentStop.comuna ? ` · ${currentStop.comuna}` : ""}
                      </>
                    ) : progress >= 1 ? (
                      "Llegó al terminal"
                    ) : (
                      "Recorre el trazado de punta a punta"
                    )}
                  </p>
                  <label className="sr-only" htmlFor="ride-progress">Posición en el recorrido</label>
                  <input
                    id="ride-progress"
                    type="range"
                    min={0}
                    max={1000}
                    value={Math.round(progress * 1000)}
                    aria-valuetext={`${formatKm(progress * geometry.total)} de ${formatKm(geometry.total)}`}
                    onChange={(event) => seek(Number(event.target.value) / 1000)}
                    className="ride-range mt-1 w-full"
                    style={{ "--ride": `${progress * 100}%`, "--ride-color": color } as React.CSSProperties}
                  />
                </div>
                <span className="w-16 shrink-0 text-right text-xs text-board-muted tabular-nums">
                  {formatKm(progress * geometry.total)}
                </span>
                <Button type="button" variant="ghost" size="icon-sm" onClick={reset} className="shrink-0 text-board-muted hover:bg-board-line hover:text-board-foreground" aria-label="Volver al inicio">
                  <RotateCcw aria-hidden />
                </Button>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="stops-title" className="flex max-h-[42rem] min-h-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-surface">
          <header className="flex flex-col gap-3 border-b px-5 pt-5 pb-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="stops-title" className="text-base font-semibold tracking-tight">Paraderos</h2>
              <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">{visibleStops.length} de {geometry.stops.length}</span>
            </div>
            <label className="relative">
              <span className="sr-only">Buscar paradero</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Nombre, código, comuna o calle" className="pl-9" />
            </label>
          </header>
          <ol ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
            {visibleStops.map(({ stop, index }) => {
              const isActive = active === index;
              const passed = currentStopIndex !== null && index <= currentStopIndex;
              const isCurrent = currentStopIndex === index;
              const isTerminal = index === 0 || index === geometry.stops.length - 1;
              return (
                <li key={`${stop.code}-${index}`} data-index={index} className="relative pl-7">
                  <span aria-hidden className={cn("absolute top-0 bottom-0 left-[0.6875rem] w-[3px]", index === 0 && "top-5", index === geometry.stops.length - 1 && "bottom-auto h-5")} style={{ backgroundColor: passed ? color : "var(--border)" }} />
                  <span
                    aria-hidden
                    className={cn(
                      "absolute top-[0.9rem] left-[0.3125rem] size-[0.9375rem] rounded-full border-[3px] bg-card transition-transform duration-(--duration-fast) motion-reduce:transition-none",
                      isTerminal && "size-[0.9375rem]",
                      (isActive || isCurrent) && "scale-125",
                    )}
                    style={{ borderColor: isActive || isCurrent ? "var(--identity-accent)" : passed || isTerminal ? color : "var(--muted-foreground)" }}
                  />
                  <button
                    type="button"
                    onClick={() => setActive(index)}
                    aria-current={isActive ? "true" : undefined}
                    className={cn(
                      "flex w-full flex-col gap-1 rounded-xl px-3 py-2.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-colors",
                      isActive && "bg-muted",
                    )}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-sm leading-snug font-medium">{stop.name ?? "Paradero sin nombre"}</span>
                      <span className="shrink-0 font-mono text-[0.6875rem] text-muted-foreground">{stop.code ?? ""}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {[stop.comuna, stop.axis].filter(Boolean).join(" · ") || "—"}
                    </span>
                  </button>
                  {stop.code || stop.transfers.length > 0 ? (
                    <div className="mb-1 flex flex-wrap items-center gap-1 px-3">
                      {stop.code ? (
                        <Link
                          href={`/stops/${encodeURIComponent(stop.code)}`}
                          aria-label={`Ficha de ${stop.name ?? stop.code}`}
                          className="inline-flex min-h-6 items-center rounded-sm px-1.5 text-xs font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          Ficha
                        </Link>
                      ) : null}
                      {stop.transfers.slice(0, 8).map((code) => (
                        <Link
                          key={code}
                          href={`/routes/${encodeURIComponent(code)}`}
                          aria-label={`Combinación con recorrido ${code}`}
                          className="inline-flex min-h-6 min-w-6 items-center rounded-md border bg-card px-1.5 font-mono text-[0.6875rem] font-medium hover:border-foreground/30 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          {code}
                        </Link>
                      ))}
                      {stop.transfers.length > 8 ? (
                        <span className="px-1 text-[0.6875rem] text-muted-foreground">+{stop.transfers.length - 8}</span>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
            {visibleStops.length === 0 ? (
              <li className="px-3 py-8 text-center text-sm text-muted-foreground">Ningún paradero coincide con «{filter}».</li>
            ) : null}
          </ol>
        </section>
      </div>

      <section aria-labelledby="comunas-strip-title" className="rounded-2xl border bg-card p-5 shadow-surface">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="comunas-strip-title" className="text-base font-semibold tracking-tight">Comunas en el camino</h2>
          <p className="text-xs text-muted-foreground">En orden de paso; el ancho es la cantidad de paraderos</p>
        </div>
        <ol className="flex h-11 w-full overflow-hidden rounded-xl border">
          {stats.comunas.map((run, i) => (
            <li
              key={`${run.comuna}-${i}`}
              title={`${run.comuna}: ${run.count} paraderos`}
              className="group/comuna relative flex min-w-0 items-center justify-center border-r px-1 last:border-r-0 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-left-2"
              style={{
                flexGrow: run.count,
                flexBasis: 0,
                backgroundColor: `color-mix(in oklab, ${color} ${i % 2 === 0 ? 22 : 10}%, var(--card))`,
                animationDelay: `${i * 60}ms`,
                animationFillMode: "both",
              }}
            >
              <span className="truncate text-[0.6875rem] font-medium">{run.comuna}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="spacing-title" className="rounded-2xl border bg-card p-5 shadow-surface">
        <div className="mb-2 space-y-1">
          <h2 id="spacing-title" className="text-base font-semibold tracking-tight">Distancia entre paraderos</h2>
          <p className="text-sm text-muted-foreground">Metros sobre el trazado desde el paradero anterior. Haz clic en una barra para verlo en el mapa.</p>
        </div>
        <StopSpacingChart
          gaps={geometry.offsets.map((offset, i) => {
            const previous = geometry.offsets[i - 1];
            return i > 0 && offset !== null && previous !== null && previous !== undefined ? Math.max(0, offset - previous) : null;
          })}
          names={geometry.stops.map((s) => s.name ?? s.code ?? "—")}
          onSelect={setActive}
          color={color}
        />
      </section>
    </div>
  );
}
