"use client";

import type { Map as MapLibreMap, Popup } from "maplibre-gl";
import { useCallback, useMemo, useRef, useState } from "react";

import { MapCanvas } from "@/components/map/map-canvas";
import { formatNumber } from "@/lib/format";

import { stopPopup } from "./stop-popup";

type Mode = "heat" | "stops" | "lines";

const MODES: { id: Mode; label: string }[] = [
  { id: "heat", label: "Intensidad" },
  { id: "stops", label: "Paraderos" },
  { id: "lines", label: "Trazados" },
];

const THRESHOLDS = [1, 5, 10, 20];

export function NetworkMap({ points, canOpenRoutes }: { points: [number, number, number, string][]; canOpenRoutes: boolean }) {
  const mapRef = useRef<MapLibreMap | null>(null);
  const [mode, setMode] = useState<Mode>("heat");
  const [minRoutes, setMinRoutes] = useState(1);
  const maxRoutes = useMemo(() => points.reduce((max, p) => Math.max(max, p[2]), 0), [points]);
  const visible = useMemo(() => points.filter((p) => p[2] >= minRoutes).length, [points, minRoutes]);

  const applyView = useCallback((map: MapLibreMap, nextMode: Mode, nextMin: number) => {
    const filter = [">=", ["get", "routes"], nextMin] as never;
    map.setFilter("stops-heat", filter);
    map.setFilter("stops-dots", filter);
    map.setLayoutProperty("stops-heat", "visibility", nextMode === "heat" ? "visible" : "none");
    map.setLayoutProperty("stops-dots", "visibility", nextMode === "lines" ? "none" : "visible");
    if (map.getLayer("lines")) map.setLayoutProperty("lines", "visibility", nextMode === "lines" ? "visible" : "none");
    map.setPaintProperty("stops-dots", "circle-opacity", nextMode === "heat"
      ? ["interpolate", ["linear"], ["zoom"], 12.5, 0, 14, 0.9]
      : 0.85);
    map.setPaintProperty("stops-dots", "circle-stroke-opacity", nextMode === "heat"
      ? ["interpolate", ["linear"], ["zoom"], 12.5, 0, 14, 1]
      : 1);
  }, []);

  const onReady = useCallback(
    (map: MapLibreMap, maplibre: typeof import("maplibre-gl")) => {
      mapRef.current = map;
      map.addSource("stops", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: points.map(([lon, lat, routes, code]) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: [lon, lat] },
            properties: { routes, code },
          })),
        },
      });
      map.addLayer({
        id: "stops-heat",
        type: "heatmap",
        source: "stops",
        maxzoom: 15,
        paint: {
          "heatmap-weight": ["interpolate", ["linear"], ["get", "routes"], 1, 0.08, 10, 0.45, 30, 1],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 9, 0.7, 14, 2.2],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 9, 5, 12, 14, 15, 26],
          "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0.95, 15, 0.25],
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0, "rgba(0,0,0,0)",
            0.15, "rgba(120,20,36,0.55)",
            0.4, "#c41f3a",
            0.65, "#ff5265",
            0.85, "#ffb3bc",
            1, "#ffffff",
          ],
        },
      });
      map.addLayer({
        id: "stops-dots",
        type: "circle",
        source: "stops",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, ["interpolate", ["linear"], ["get", "routes"], 1, 1.4, 30, 4],
            15, ["interpolate", ["linear"], ["get", "routes"], 1, 4, 30, 11]],
          "circle-color": ["interpolate", ["linear"], ["get", "routes"], 1, "#6b6b6b", 6, "#ff5265", 25, "#ffffff"],
          "circle-stroke-color": "#101011",
          "circle-stroke-width": 1,
        },
      });
      applyView(map, "heat", 1);

      let popup: Popup | undefined;
      const onClick = async (event: { features?: { properties: Record<string, unknown> }[]; lngLat: { lng: number; lat: number } }) => {
        const code = event.features?.[0]?.properties.code;
        if (typeof code !== "string") return;
        popup?.remove();
        popup = new maplibre.Popup({ closeButton: true, maxWidth: "300px", className: "board-popup" })
          .setLngLat(event.lngLat)
          .setDOMContent(await stopPopup(code, { linkRoutes: canOpenRoutes }))
          .addTo(map);
      };
      map.on("click", "stops-dots", onClick);
      map.on("mouseenter", "stops-dots", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "stops-dots", () => (map.getCanvas().style.cursor = ""));
    },
    [applyView, points, canOpenRoutes],
  );

  const [linesState, setLinesState] = useState<"idle" | "loading" | "ready" | "error">("idle");

  /** The shapes (~1 MB) are only downloaded the first time "Trazados" is chosen. */
  const ensureLines = async (map: MapLibreMap) => {
    if (map.getSource("lines") || linesState === "loading") return;
    setLinesState("loading");
    try {
      const response = await fetch("/api/network/lines", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const lines = (await response.json()) as { code: string; color: string | null; path: [number, number][] }[];
      map.addSource("lines", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: lines.map((line) => ({
            type: "Feature",
            geometry: { type: "LineString", coordinates: line.path },
            properties: { code: line.code, color: line.color ?? "#8f8f8f" },
          })),
        },
      });
      map.addLayer(
        {
          id: "lines",
          type: "line",
          source: "lines",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": ["get", "color"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.6, 14, 2.4],
            "line-opacity": 0.5,
          },
        },
        "stops-heat",
      );
      setLinesState("ready");
    } catch {
      setLinesState("error");
    }
  };

  const change = async (nextMode: Mode, nextMin: number) => {
    setMode(nextMode);
    setMinRoutes(nextMin);
    const map = mapRef.current;
    if (!map?.getLayer("stops-heat")) return;
    if (nextMode === "lines") await ensureLines(map);
    applyView(map, nextMode, nextMin);
  };

  return (
    <div className="relative">
      <MapCanvas onReady={onReady} className="h-[30rem] lg:h-[36rem]" ariaLabel="Mapa de paraderos de la red" />
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2 sm:inset-x-4 sm:top-4">
        <div className="pointer-events-auto flex gap-0.5 rounded-lg border border-board-line bg-board/85 p-0.5 backdrop-blur-md" role="group" aria-label="Vista del mapa">
          {MODES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => change(id, minRoutes)}
              className="min-h-8 rounded-md px-2.5 text-xs font-medium text-board-muted hover:text-board-foreground aria-pressed:bg-board-line aria-pressed:text-board-foreground motion-safe:transition-colors"
            >
              {label}
            </button>
          ))}
        </div>
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-board-line bg-board/85 p-0.5 backdrop-blur-md" role="group" aria-label="Mínimo de recorridos por paradero">
          <span className="px-2 text-xs text-board-muted">Recorridos ≥</span>
          {THRESHOLDS.filter((t) => t <= maxRoutes).map((threshold) => (
            <button
              key={threshold}
              type="button"
              aria-pressed={minRoutes === threshold}
              onClick={() => change(mode, threshold)}
              className="min-h-8 min-w-8 rounded-md px-2 text-xs font-medium text-board-muted tabular-nums hover:text-board-foreground aria-pressed:bg-signal aria-pressed:text-board motion-safe:transition-colors"
            >
              {threshold}
            </button>
          ))}
        </div>
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-board-line bg-board/85 px-3 py-2 text-xs text-board-muted backdrop-blur-md sm:bottom-4 sm:left-4">
{mode === "lines" ? null : (
          <>
        <div className="mb-1.5 flex items-center justify-between gap-6">
          <span>Pocos recorridos</span>
          <span>Muchos</span>
        </div>
        <div className="h-1.5 w-44 rounded-full bg-[linear-gradient(90deg,#781424,#c41f3a,#ff5265,#ffb3bc,#fff)]" aria-hidden />
                  </>
        )}
        <p className="mt-1.5 text-board-foreground tabular-nums" aria-live="polite">
          {mode === "lines"
            ? linesState === "loading"
              ? "Cargando trazados…"
              : linesState === "error"
                ? "No se pudieron cargar los trazados"
                : "Trazados de todos los recorridos, en el color de su empresa"
            : `${formatNumber(visible)} paraderos visibles`}
        </p>
      </div>
    </div>
  );
}
