/** Pure helpers for the bus-network section (no I/O; unit-tested). */

export type LonLat = [number, number];

export const DAY_TYPES = [
  { id: "weekday", label: "Lunes a viernes" },
  { id: "saturday", label: "Sábado" },
  { id: "sunday_holiday", label: "Domingo y festivos" },
] as const;

export type DayType = (typeof DAY_TYPES)[number]["id"];

export const DIRECTION_LABEL: Record<string, string> = { ida: "Ida", regreso: "Regreso" };

/** Parses the "lon lat;lon lat" string built by the sync query. Invalid points are dropped. */
export function parsePath(text: string | null | undefined): LonLat[] {
  if (!text) return [];
  return text.split(";").flatMap((pair) => {
    const [lon, lat] = pair.trim().split(" ").map(Number);
    return Number.isFinite(lon) && Number.isFinite(lat) ? [[lon, lat] as LonLat] : [];
  });
}

const EARTH_RADIUS_M = 6_371_008.8;

/** Great-circle distance in meters. */
export function haversineMeters([lon1, lat1]: LonLat, [lon2, lat2]: LonLat): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function pathLengthMeters(path: LonLat[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += haversineMeters(path[i - 1], path[i]);
  return total;
}

/** Cumulative distance at each vertex; used to move a marker along the shape. */
export function cumulativeDistances(path: LonLat[]): number[] {
  const out = [0];
  for (let i = 1; i < path.length; i++) out.push(out[i - 1] + haversineMeters(path[i - 1], path[i]));
  return out;
}

/** Point at `distance` meters along the path (clamped to its ends). */
export function pointAlong(path: LonLat[], cumulative: number[], distance: number): LonLat {
  if (path.length === 0) return [0, 0];
  if (distance <= 0) return path[0];
  const total = cumulative[cumulative.length - 1];
  if (distance >= total) return path[path.length - 1];
  let lo = 0;
  let hi = cumulative.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] <= distance) lo = mid;
    else hi = mid;
  }
  const span = cumulative[hi] - cumulative[lo] || 1;
  const t = (distance - cumulative[lo]) / span;
  return [path[lo][0] + (path[hi][0] - path[lo][0]) * t, path[lo][1] + (path[hi][1] - path[lo][1]) * t];
}

/**
 * Distance along the shape where each stop sits: the nearest vertex, searched
 * forward from the previous stop so that loops do not send a stop backwards.
 */
export function stopOffsets(path: LonLat[], cumulative: number[], stops: (LonLat | null)[]): (number | null)[] {
  let from = 0;
  return stops.map((stop) => {
    if (!stop || path.length === 0) return null;
    let best = from;
    let bestDistance = Infinity;
    // Look ahead a bounded window first; fall back to the whole remainder.
    for (const limit of [Math.min(path.length, from + 400), path.length]) {
      for (let i = from; i < limit; i++) {
        const d = haversineMeters(stop, path[i]);
        if (d < bestDistance) {
          bestDistance = d;
          best = i;
        }
      }
      if (bestDistance < 150) break;
    }
    from = best;
    return cumulative[best];
  });
}

/** "05:30" → 330. Returns null for anything that is not HH:MM. */
export function toMinutes(value: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value?.trim() ?? "");
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Service window in minutes; an end before the start runs past midnight. */
export function serviceWindow(start: string | null, end: string | null): [number, number] | null {
  const from = toMinutes(start);
  let to = toMinutes(end);
  if (from === null || to === null) return null;
  if (to <= from) to += 24 * 60;
  return [from, to];
}

export type ScheduleLike = { routeCode: string; dayType: string; startTime: string | null; endTime: string | null };

/** For each hour of the day, how many distinct routes are in service at some point of it. */
export function routesInServiceByHour(schedules: ScheduleLike[], dayType: string): number[] {
  const byHour = Array.from({ length: 24 }, () => new Set<string>());
  for (const schedule of schedules) {
    if (schedule.dayType !== dayType) continue;
    const window = serviceWindow(schedule.startTime, schedule.endTime);
    if (!window) continue;
    for (let hour = 0; hour < 48; hour++) {
      const from = hour * 60;
      if (window[0] < from + 60 && window[1] > from) byHour[hour % 24].add(schedule.routeCode);
    }
  }
  return byHour.map((set) => set.size);
}

/** Fixed-width histogram; the last bin collects everything above it. */
export function histogram(values: number[], binSize: number, maxBins: number): { from: number; count: number }[] {
  const bins = Array.from({ length: maxBins }, (_, i) => ({ from: i * binSize, count: 0 }));
  for (const value of values) {
    bins[Math.min(maxBins - 1, Math.max(0, Math.floor(value / binSize)))].count++;
  }
  return bins;
}

/** Collapses an ordered list of comunas into consecutive runs: A,A,B,A → A(2),B(1),A(1). */
export function comunaRuns(comunas: (string | null)[]): { comuna: string; count: number }[] {
  const runs: { comuna: string; count: number }[] = [];
  for (const raw of comunas) {
    const comuna = raw ?? "Sin comuna";
    const last = runs[runs.length - 1];
    if (last?.comuna === comuna) last.count++;
    else runs.push({ comuna, count: 1 });
  }
  return runs;
}

const LOWERCASE_WORDS = new Set(["de", "del", "y"]);

/** "PEDRO AGUIRRE CERDA" → "Pedro Aguirre Cerda"; connectors stay lowercase except first. */
export function formatComuna(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  return text
    .toLocaleLowerCase("es-CL")
    .split(/\s+/)
    .map((word, i) => (i > 0 && LOWERCASE_WORDS.has(word) ? word : word.charAt(0).toLocaleUpperCase("es-CL") + word.slice(1)))
    .join(" ");
}

/** Normalizes an operator color from red.cl ("#00A77F", "00a77f") to "#00a77f", or null. */
export function normalizeColor(value: string | null | undefined): string | null {
  const hex = value?.trim().replace(/^#/, "").toLowerCase();
  return hex && /^[0-9a-f]{6}$/.test(hex) ? `#${hex}` : null;
}

export function formatKm(meters: number): string {
  return `${(meters / 1000).toLocaleString("es-CL", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km`;
}


/** Group route codes by their leading letter, with numeric codes grouped as trunk routes. */
export function routeZone(code: string): string {
  const letter = /^[A-Z]/i.exec(code)?.[0]?.toUpperCase();
  return letter ? `Zona ${letter}` : "Troncal";
}

/** The parts of a route a new version can change, as the pipeline flags them. */
export const CHANGE_LABELS = [
  ["stops", "Paraderos"],
  ["shape", "Trazado"],
  ["schedule", "Horarios"],
  ["operator", "Operador"],
] as const;
