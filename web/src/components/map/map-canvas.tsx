"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/** OpenFreeMap: free vector tiles without keys (OpenMapTiles schema, © OpenStreetMap). */
const STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
const SANTIAGO: [number, number] = [-70.65, -33.45];
const LOCALE = {
  "Map.Title": "Mapa interactivo",
  "Marker.Title": "Marcador",
  "NavigationControl.ZoomIn": "Acercar mapa",
  "NavigationControl.ZoomOut": "Alejar mapa",
  "AttributionControl.ToggleAttribution": "Créditos del mapa",
  "Popup.Close": "Cerrar detalle del paradero",
};

type MapCanvasProps = {
  /** Called once the style has loaded; add sources and layers here. Return a cleanup if needed. */
  onReady: (map: MapLibreMap, maplibre: typeof import("maplibre-gl")) => void | (() => void);
  className?: string;
  ariaLabel: string;
  initialZoom?: number;
};

/**
 * Dark "departure board" map. MapLibre is loaded on demand so it only weighs on
 * the pages that draw a map.
 */
export function MapCanvas({ onReady, className, ariaLabel, initialZoom = 10 }: MapCanvasProps) {
  const container = useRef<HTMLDivElement>(null);
  const ready = useRef(onReady);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    ready.current = onReady;
  }, [onReady]);

  useEffect(() => {
    let map: MapLibreMap | undefined;
    let cleanup: void | (() => void);
    let cancelled = false;

    import("maplibre-gl")
      .then((maplibre) => {
        if (cancelled || !container.current) return;
        // MapLibre derives its worker URL from its own module URL, which breaks once
        // bundled; point it at the worker file the bundler emits as a static asset.
        maplibre.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        map = new maplibre.Map({
          container: container.current,
          style: STYLE_URL,
          center: SANTIAGO,
          zoom: initialZoom,
          locale: LOCALE,
          attributionControl: { compact: true },
          fadeDuration: reduceMotion ? 0 : 300,
          dragRotate: false,
          pitchWithRotate: false,
        });
        map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
        map.on("load", () => {
          if (!map) return;
          cleanup = ready.current(map, maplibre);
          setStatus("ready");
        });
        map.on("error", (event) => {
          // Tile hiccups are recoverable; only a style failure leaves the map empty.
          if (!map?.isStyleLoaded()) setStatus("error");
          console.warn("map error", event.error?.message);
        });
      })
      .catch(() => setStatus("error"));

    return () => {
      cancelled = true;
      if (typeof cleanup === "function") cleanup();
      map?.remove();
    };
  }, [initialZoom]);

  return (
    <div className={cn("relative isolate overflow-hidden bg-board", className)}>
      <div ref={container} role="region" aria-label={ariaLabel} className="size-full" />
      {status !== "ready" ? (
        <div role="status" className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-board-muted">
          {status === "loading" ? (
            <span className="flex items-center gap-2">
              <span className="status-dot-live size-1.5 rounded-full bg-signal text-signal" aria-hidden />
              Cargando mapa…
            </span>
          ) : (
            "No se pudo cargar el mapa base. Revisa tu conexión."
          )}
        </div>
      ) : null}
    </div>
  );
}
