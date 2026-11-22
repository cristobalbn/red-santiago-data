/**
 * SIMULATED metrics for the demo analysis tabs.
 *
 * The entities (stops, routes, operators, schedules) are real; every metric this
 * module returns (boardings, speeds, occupancy, punctuality...) is generated.
 * It is deterministic: a seed derived from each entity keeps the numbers stable
 * between reloads. Pages that use it must say the data is simulated.
 */

/** FNV-1a hash → 32-bit seed. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32 PRNG: small, fast and good enough for demo data. */
export function seeded(seed: string): () => number {
  let state = hash(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (r: () => number, min: number, max: number) => min + (max - min) * r();
const round1 = (value: number) => Math.round(value * 10) / 10;
const gauss = (x: number, mu: number, sigma: number) => Math.exp(-((x - mu) ** 2) / (2 * sigma ** 2));

export const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;

/** Relative demand by hour (0..1): morning and evening commute peaks, quiet nights. */
export function demandProfile(hour: number, weekend: boolean): number {
  if (weekend) return 0.08 + 0.55 * gauss(hour, 12.5, 3.6) + 0.25 * gauss(hour, 19, 2);
  return 0.05 + 1 * gauss(hour, 7.6, 1.2) + 0.45 * gauss(hour, 13.5, 2.2) + 0.85 * gauss(hour, 18.6, 1.5);
}

// ------------------------------------------------------------------ stops

export type StopInput = { code: string; name: string | null; comuna: string | null; routes: number };

export type StopMetrics = StopInput & {
  boardings: number;
  waitMinutes: number;
  shelter: boolean;
  accessible: boolean;
  kind: "Con refugio" | "Con tótem" | "Simple" | "Intermodal";
};

export function stopMetrics(stops: StopInput[]): StopMetrics[] {
  return stops.map((stop) => {
    const r = seeded(`stop:${stop.code}`);
    const intermodal = /metro|estaci[oó]n|terminal|intermodal/i.test(stop.name ?? "");
    const boardings = Math.round(stop.routes * between(r, 120, 260) * (intermodal ? 2.4 : 1) + between(r, 30, 260));
    const shelter = intermodal || r() < 0.62;
    return {
      ...stop,
      boardings,
      waitMinutes: round1(Math.max(1.5, between(r, 4, 12) / Math.sqrt(Math.max(1, stop.routes)) * 2.4)),
      shelter,
      accessible: intermodal || r() < 0.48,
      kind: intermodal ? "Intermodal" : shelter ? (r() < 0.35 ? "Con tótem" : "Con refugio") : "Simple",
    };
  });
}

/** Boardings by weekday × hour (5:00–23:00) for the whole network. */
export function weeklyBoardings(): { hours: number[]; values: [number, number, number][] } {
  const r = seeded("weekly-boardings");
  const hours = Array.from({ length: 19 }, (_, i) => i + 5);
  const values: [number, number, number][] = [];
  WEEKDAYS.forEach((_, day) => {
    const weekend = day >= 5;
    const scale = day === 4 ? 0.95 : day === 5 ? 0.62 : day === 6 ? 0.42 : 1;
    hours.forEach((hour, i) => {
      values.push([i, day, Math.round(demandProfile(hour, weekend) * scale * between(r, 92_000, 104_000))]);
    });
  });
  return { hours, values };
}

// ------------------------------------------------------------------ routes

export type RouteInput = { code: string; operator: string | null; color: string | null; meters: number; stops: number };

export type RouteMetrics = RouteInput & {
  zone: string;
  speedKmh: number;
  travelMinutes: number;
  passengers: number;
  occupancy: number;
  regularity: number;
};

/** Real classification: numeric codes are trunk routes; a leading letter is the local zone. */
export function routeZone(code: string): string {
  const letter = /^[A-Z]/i.exec(code)?.[0]?.toUpperCase();
  return letter ? `Zona ${letter}` : "Troncal";
}

export function routeMetrics(routes: RouteInput[]): RouteMetrics[] {
  return routes.map((route) => {
    const r = seeded(`route:${route.code}`);
    const km = route.meters / 1000;
    const speed = round1(Math.min(28, between(r, 13, 19) + km * 0.18));
    const passengers = Math.round(route.stops * between(r, 55, 130) + km * between(r, 80, 160));
    return {
      ...route,
      zone: routeZone(route.code),
      speedKmh: speed,
      travelMinutes: Math.round((km / speed) * 60),
      passengers,
      occupancy: Math.round(Math.min(98, between(r, 38, 70) + passengers / 900)),
      regularity: round1(between(r, 72, 97)),
    };
  });
}

// ------------------------------------------------------------------ operators

export type OperatorInput = { name: string; color: string | null; routes: number; meters: number };

export const QUALITY_DIMENSIONS = ["Puntualidad", "Regularidad", "Limpieza", "Información", "Conducción"] as const;

export type OperatorMetrics = OperatorInput & {
  fleet: number;
  punctuality: number;
  satisfaction: number;
  incidents: number;
  monthly: number[];
  quality: number[];
};

export const MONTHS = ["Dic", "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov"] as const;

export function operatorMetrics(operators: OperatorInput[]): OperatorMetrics[] {
  return operators.map((operator) => {
    const r = seeded(`operator:${operator.name}`);
    const base = between(r, 80, 94);
    const monthly = MONTHS.map((_, i) => round1(Math.min(99, base + Math.sin(i / 1.9 + r() * 3) * 2.6 + between(r, -1.6, 1.6))));
    return {
      ...operator,
      fleet: Math.round(operator.routes * between(r, 11, 17)),
      punctuality: round1(monthly.reduce((a, b) => a + b, 0) / monthly.length),
      satisfaction: round1(between(r, 3.5, 4.7)),
      incidents: Math.round(operator.routes * between(r, 0.4, 2.2)),
      monthly,
      quality: QUALITY_DIMENSIONS.map(() => Math.round(between(r, 58, 97))),
    };
  });
}

// ------------------------------------------------------------------ times

export type DayKind = "weekday" | "saturday" | "sunday_holiday";

/** Average commercial speed by hour: it drops at the commute peaks. */
export function speedByHour(day: DayKind): number[] {
  const r = seeded(`speed:${day}`);
  const weekend = day !== "weekday";
  return Array.from({ length: 24 }, (_, hour) => round1(27 - demandProfile(hour, weekend) * (weekend ? 7 : 11) + between(r, -0.6, 0.6)));
}

/** Buses per hour by zone and hour (5:00–23:00). */
export function headwayMatrix(zones: string[]): { hours: number[]; values: [number, number, number][] } {
  const hours = Array.from({ length: 19 }, (_, i) => i + 5);
  const values: [number, number, number][] = [];
  zones.forEach((zone, z) => {
    const r = seeded(`headway:${zone}`);
    const size = zone === "Troncal" ? 2.2 : between(r, 0.6, 1.4);
    hours.forEach((hour, h) => values.push([h, z, Math.round((4 + demandProfile(hour, false) * 14) * size + between(r, 0, 2))]));
  });
  return { hours, values };
}

/** Share of trips by waiting time bucket (minutes). */
export function waitDistribution(): { bucket: string; share: number }[] {
  const raw = [
    ["0–3", 0.24],
    ["3–6", 0.31],
    ["6–9", 0.19],
    ["9–12", 0.12],
    ["12–15", 0.07],
    ["15–20", 0.045],
    ["20+", 0.025],
  ] as const;
  return raw.map(([bucket, share]) => ({ bucket, share }));
}
