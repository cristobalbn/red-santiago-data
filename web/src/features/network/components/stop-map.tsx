"use client";

import type { Map as MapLibreMap } from "maplibre-gl";
import { useCallback } from "react";

import { MapCanvas } from "@/components/map/map-canvas";

/** Small map centered on one stop. */
export function StopMap({ lon, lat, name }: { lon: number; lat: number; name: string }) {
  const onReady = useCallback(
    (map: MapLibreMap, maplibre: typeof import("maplibre-gl")) => {
      const element = document.createElement("div");
      element.className = "route-bus";
      element.setAttribute("aria-hidden", "true");
      new maplibre.Marker({ element }).setLngLat([lon, lat]).addTo(map);
      map.jumpTo({ center: [lon, lat], zoom: 15.5 });
    },
    [lon, lat],
  );
  return <MapCanvas onReady={onReady} className="h-80 rounded-2xl" ariaLabel={`Ubicación del paradero ${name}`} initialZoom={15} />;
}
