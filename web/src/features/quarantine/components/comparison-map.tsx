"use client";

import type { Feature, Geometry } from "geojson";
import type { Map } from "maplibre-gl";

import { MapCanvas } from "@/components/map/map-canvas";

import type { Snapshot } from "../domain";

const colors = { before: "#fbbf24", after: "#67e8f9" };

export function ComparisonMap({ before, after, code }: { before: Snapshot | null; after: Snapshot | null; code: string }) {
  const positions: [number, number][] = [];
  const layers = (["before", "after"] as const).map((version) => {
    const features: Feature<Geometry>[] = [];
    for (const { path, stops } of (version === "before" ? before : after)?.directions ?? []) {
      if (path.length > 1) {
        positions.push(...path);
        features.push({ type: "Feature", geometry: { type: "LineString", coordinates: path }, properties: {} });
      }
      for (const { lon, lat } of stops) {
        if (lon === null || lat === null) continue;
        positions.push([lon, lat]);
        features.push({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: {} });
      }
    }
    return { version, features };
  });

  function draw(map: Map, { LngLatBounds }: typeof import("maplibre-gl")) {
    for (const { version, features } of layers) {
      const color = colors[version];
      map.addSource(version, { type: "geojson", data: { type: "FeatureCollection", features }, lineMetrics: version === "after" });
      // The new path carries a trail of light that grows towards its end.
      if (version === "after") {
        map.addLayer({
          id: "after-glow", type: "line", source: version, filter: ["==", ["geometry-type"], "LineString"],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-width": 14, "line-blur": 10, "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "rgba(103,232,249,0.15)", 1, "rgba(103,232,249,0.85)"] },
        });
      }
      map.addLayer({
        id: `${version}-path`, type: "line", source: version, filter: ["==", ["geometry-type"], "LineString"],
        paint: { "line-color": color, "line-width": version === "before" ? 6 : 3 },
      });
      map.addLayer({
        id: `${version}-stops`, type: "circle", source: version, filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-color": color, "circle-radius": version === "before" ? 6 : 3, "circle-stroke-width": 1, "circle-stroke-color": "#171717" },
      });
    }
    const bounds = new LngLatBounds(positions[0], positions[0]);
    for (const position of positions) bounds.extend(position);
    map.fitBounds(bounds, { padding: 32, maxZoom: 15, duration: 0 });
  }

  if (!positions.length) return <p className="text-sm text-muted-foreground">Sin coordenadas para mostrar en el mapa.</p>;
  return (
    <figure className="flex flex-col gap-2">
      <MapCanvas onReady={draw} className="h-80 rounded-xl" ariaLabel={`Comparación del trazado y los paraderos del recorrido ${code}`} />
      <figcaption className="flex flex-wrap gap-4 text-sm">
        <span className="flex items-center gap-2"><span aria-hidden className="h-1 w-5 rounded" style={{ background: colors.before }} /> Antes</span>
        <span className="flex items-center gap-2"><span aria-hidden className="h-1 w-5 rounded" style={{ background: colors.after }} /> Después</span>
      </figcaption>
    </figure>
  );
}
