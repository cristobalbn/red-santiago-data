import type { ServingRoute, ServingSchedule, ServingStop } from "@/server/serving";

import { DAY_TYPES, type DayType, formatKm, routesInServiceByHour, serviceWindow } from "./domain";
import { normalizeOperator } from "./filters";

export type CompareMode = "operators" | "comunas";

export type OperatorComparisonProfile = {
  name: string;
  color: string | null;
  listedRoutes: number;
  retiredRoutes: number;
  directions: number;
  meters: number;
  avgDirectionMeters: number | null;
  stops: number | null;
  comunas: number;
  scheduledRoutes: number | null;
  avgServiceHours: number | null;
  serviceByHour: Partial<Record<DayType, number[]>>;
};

export type ComunaComparisonProfile = {
  name: string;
  listedRoutes: number;
  retiredRoutes: number;
  stops: number | null;
  operators: number;
  avgRoutesPerStop: number | null;
  topStop: { code: string; name: string | null; routes: number } | null;
  scheduledRoutes: number | null;
  serviceByHour: Partial<Record<DayType, number[]>>;
};

export type ComparisonMetricRow = {
  id: string;
  label: string;
  definition: string;
  valueA: number | string | null;
  valueB: number | string | null;
  formattedA: string;
  formattedB: string;
  delta: string;
};

function buildServiceByHour(
  schedules: ServingSchedule[] | null,
  routeCodes: ReadonlySet<string>,
): {
  scheduledRoutes: number | null;
  avgServiceHours: number | null;
  serviceByHour: Partial<Record<DayType, number[]>>;
} {
  if (schedules === null) {
    return { scheduledRoutes: null, avgServiceHours: null, serviceByHour: {} };
  }
  const matched = schedules.filter((s) => routeCodes.has(s.routeCode));
  const windows: { routeCode: string; dayType: string; startTime: string | null; endTime: string | null; span: number }[] = [];
  const scheduledSet = new Set<string>();
  for (const s of matched) {
    const win = serviceWindow(s.start, s.end);
    if (!win) continue;
    scheduledSet.add(s.routeCode);
    windows.push({
      routeCode: s.routeCode,
      dayType: s.dayType,
      startTime: s.start,
      endTime: s.end,
      span: (win[1] - win[0]) / 60,
    });
  }
  const serviceByHour: Partial<Record<DayType, number[]>> = {};
  for (const { id } of DAY_TYPES) {
    if (windows.some((w) => w.dayType === id)) {
      serviceByHour[id] = routesInServiceByHour(windows, id);
    }
  }
  const avgServiceHours = windows.length
    ? windows.reduce((sum, w) => sum + w.span, 0) / windows.length
    : null;
  return {
    scheduledRoutes: scheduledSet.size,
    avgServiceHours,
    serviceByHour,
  };
}

function formatInt(value: number | null): string {
  return value === null ? "—" : value.toLocaleString("es-CL");
}

function formatDec(value: number | null, suffix = ""): string {
  if (value === null) return "—";
  const text = value.toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return suffix ? `${text} ${suffix}` : text;
}

function formatDeltaInt(a: number | null, b: number | null): string {
  if (a === null || b === null) return "—";
  const diff = a - b;
  if (diff === 0) return "0";
  return `${diff > 0 ? "+" : "−"}${Math.abs(diff).toLocaleString("es-CL")}`;
}

function formatDeltaDec(a: number | null, b: number | null, suffix = ""): string {
  if (a === null || b === null) return "—";
  const diff = a - b;
  if (Math.abs(diff) < 0.05) return suffix ? `0,0 ${suffix}` : "0,0";
  const formatted = Math.abs(diff).toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const sign = diff > 0 ? "+" : "−";
  return suffix ? `${sign}${formatted} ${suffix}` : `${sign}${formatted}`;
}

export function buildOperatorProfile(
  name: string,
  routes: ServingRoute[],
  stops: ServingStop[] | null,
  schedules: ServingSchedule[] | null,
): OperatorComparisonProfile {
  const ownRoutes = routes.filter((r) => normalizeOperator(r.operator) === name);
  const routeCodes = new Set(ownRoutes.map((r) => r.code));
  const directions = ownRoutes.flatMap((r) => r.destinations);
  const meters = directions.reduce((sum, d) => sum + d.meters, 0);
  const comunas = new Set(ownRoutes.flatMap((r) => r.comunas));
  const servedStops = stops === null ? null : stops.filter((s) => s.routes.some((code) => routeCodes.has(code))).length;
  const scheduleStats = buildServiceByHour(schedules, routeCodes);

  return {
    name,
    color: ownRoutes.find((r) => r.color)?.color ?? null,
    listedRoutes: ownRoutes.filter((r) => r.listed !== false).length,
    retiredRoutes: ownRoutes.filter((r) => r.listed === false).length,
    directions: directions.length,
    meters,
    avgDirectionMeters: directions.length ? meters / directions.length : null,
    stops: servedStops,
    comunas: comunas.size,
    scheduledRoutes: scheduleStats.scheduledRoutes,
    avgServiceHours: scheduleStats.avgServiceHours,
    serviceByHour: scheduleStats.serviceByHour,
  };
}

export function buildOperatorComparisonRows(
  a: OperatorComparisonProfile,
  b: OperatorComparisonProfile,
): ComparisonMetricRow[] {
  const kmA = a.meters / 1000;
  const kmB = b.meters / 1000;
  const avgKmA = a.avgDirectionMeters === null ? null : a.avgDirectionMeters / 1000;
  const avgKmB = b.avgDirectionMeters === null ? null : b.avgDirectionMeters / 1000;

  return [
    {
      id: "listedRoutes",
      label: "Recorridos listados",
      definition: "Recorridos vigentes publicados por red.cl para el operador en el alcance actual.",
      valueA: a.listedRoutes,
      valueB: b.listedRoutes,
      formattedA: formatInt(a.listedRoutes),
      formattedB: formatInt(b.listedRoutes),
      delta: formatDeltaInt(a.listedRoutes, b.listedRoutes),
    },
    {
      id: "directions",
      label: "Sentidos publicados",
      definition: "Total de sentidos (ida y regreso) con trazado publicado.",
      valueA: a.directions,
      valueB: b.directions,
      formattedA: formatInt(a.directions),
      formattedB: formatInt(b.directions),
      delta: formatDeltaInt(a.directions, b.directions),
    },
    {
      id: "totalKm",
      label: "Trazado total",
      definition: "Suma del largo en kilómetros de todos los sentidos publicados.",
      valueA: Math.round(kmA * 10) / 10,
      valueB: Math.round(kmB * 10) / 10,
      formattedA: formatKm(a.meters),
      formattedB: formatKm(b.meters),
      delta: formatDeltaDec(kmA, kmB, "km"),
    },
    {
      id: "avgDirectionKm",
      label: "Largo promedio por sentido",
      definition: "Trazado total dividido por el número de sentidos publicados; muestra «—» si no hay sentidos.",
      valueA: avgKmA === null ? null : Math.round(avgKmA * 10) / 10,
      valueB: avgKmB === null ? null : Math.round(avgKmB * 10) / 10,
      formattedA: avgKmA === null ? "—" : formatDec(avgKmA, "km"),
      formattedB: avgKmB === null ? "—" : formatDec(avgKmB, "km"),
      delta: formatDeltaDec(avgKmA, avgKmB, "km"),
    },
    {
      id: "stops",
      label: "Paraderos atendidos",
      definition: "Paraderos únicos de la publicación por los que pasa al menos un recorrido del operador.",
      valueA: a.stops,
      valueB: b.stops,
      formattedA: formatInt(a.stops),
      formattedB: formatInt(b.stops),
      delta: formatDeltaInt(a.stops, b.stops),
    },
    {
      id: "comunas",
      label: "Comunas cubiertas",
      definition: "Comunas distintas presentes en los recorridos del operador.",
      valueA: a.comunas,
      valueB: b.comunas,
      formattedA: formatInt(a.comunas),
      formattedB: formatInt(b.comunas),
      delta: formatDeltaInt(a.comunas, b.comunas),
    },
    {
      id: "scheduledRoutes",
      label: "Recorridos con horario",
      definition: "Recorridos que tienen al menos una ventana horaria válida publicada.",
      valueA: a.scheduledRoutes,
      valueB: b.scheduledRoutes,
      formattedA: formatInt(a.scheduledRoutes),
      formattedB: formatInt(b.scheduledRoutes),
      delta: formatDeltaInt(a.scheduledRoutes, b.scheduledRoutes),
    },
    {
      id: "avgServiceHours",
      label: "Horas promedio de servicio",
      definition: "Duración promedio de las ventanas horarias publicadas (primera a última salida).",
      valueA: a.avgServiceHours === null ? null : Math.round(a.avgServiceHours * 10) / 10,
      valueB: b.avgServiceHours === null ? null : Math.round(b.avgServiceHours * 10) / 10,
      formattedA: formatDec(a.avgServiceHours, "h"),
      formattedB: formatDec(b.avgServiceHours, "h"),
      delta: formatDeltaDec(a.avgServiceHours, b.avgServiceHours, "h"),
    },
  ];
}

export function buildComunaProfile(
  name: string,
  routes: ServingRoute[],
  stops: ServingStop[] | null,
  schedules: ServingSchedule[] | null,
): ComunaComparisonProfile {
  const ownRoutes = routes.filter((r) => r.comunas.includes(name));
  const routeCodes = new Set(ownRoutes.map((r) => r.code));
  const operators = new Set(ownRoutes.map((r) => normalizeOperator(r.operator)));
  const ownStops = stops === null ? null : stops.filter((s) => s.comuna === name);
  const topStopRaw = ownStops && ownStops.length > 0
    ? [...ownStops].sort((x, y) => y.routes.length - x.routes.length || x.code.localeCompare(y.code))[0]
    : null;
  const avgRoutesPerStop = ownStops && ownStops.length > 0
    ? ownStops.reduce((sum, s) => sum + s.routes.length, 0) / ownStops.length
    : null;
  const scheduleStats = buildServiceByHour(schedules, routeCodes);

  return {
    name,
    listedRoutes: ownRoutes.filter((r) => r.listed !== false).length,
    retiredRoutes: ownRoutes.filter((r) => r.listed === false).length,
    stops: ownStops === null ? null : ownStops.length,
    operators: operators.size,
    avgRoutesPerStop,
    topStop: topStopRaw ? { code: topStopRaw.code, name: topStopRaw.name, routes: topStopRaw.routes.length } : null,
    scheduledRoutes: scheduleStats.scheduledRoutes,
    serviceByHour: scheduleStats.serviceByHour,
  };
}

export function buildComunaComparisonRows(
  a: ComunaComparisonProfile,
  b: ComunaComparisonProfile,
): ComparisonMetricRow[] {
  return [
    {
      id: "listedRoutes",
      label: "Recorridos que pasan",
      definition: "Recorridos listados publicados cuyo trazado incluye esta comuna.",
      valueA: a.listedRoutes,
      valueB: b.listedRoutes,
      formattedA: formatInt(a.listedRoutes),
      formattedB: formatInt(b.listedRoutes),
      delta: formatDeltaInt(a.listedRoutes, b.listedRoutes),
    },
    {
      id: "stops",
      label: "Paraderos en la comuna",
      definition: "Paraderos únicos publicados ubicados en la comuna; «—» si faltan datos de paraderos.",
      valueA: a.stops,
      valueB: b.stops,
      formattedA: formatInt(a.stops),
      formattedB: formatInt(b.stops),
      delta: formatDeltaInt(a.stops, b.stops),
    },
    {
      id: "operators",
      label: "Operadores presentes",
      definition: "Empresas operadoras distintas con al menos un recorrido que pasa por la comuna.",
      valueA: a.operators,
      valueB: b.operators,
      formattedA: formatInt(a.operators),
      formattedB: formatInt(b.operators),
      delta: formatDeltaInt(a.operators, b.operators),
    },
    {
      id: "avgRoutesPerStop",
      label: "Recorridos por paradero",
      definition: "Promedio de recorridos que pasan por cada paradero de la comuna; «—» si no hay paraderos.",
      valueA: a.avgRoutesPerStop === null ? null : Math.round(a.avgRoutesPerStop * 10) / 10,
      valueB: b.avgRoutesPerStop === null ? null : Math.round(b.avgRoutesPerStop * 10) / 10,
      formattedA: formatDec(a.avgRoutesPerStop),
      formattedB: formatDec(b.avgRoutesPerStop),
      delta: formatDeltaDec(a.avgRoutesPerStop, b.avgRoutesPerStop),
    },
    {
      id: "scheduledRoutes",
      label: "Recorridos con horario",
      definition: "Recorridos de la comuna que tienen al menos una ventana horaria válida publicada.",
      valueA: a.scheduledRoutes,
      valueB: b.scheduledRoutes,
      formattedA: formatInt(a.scheduledRoutes),
      formattedB: formatInt(b.scheduledRoutes),
      delta: formatDeltaInt(a.scheduledRoutes, b.scheduledRoutes),
    },
    {
      id: "topStop",
      label: "Paradero más conectado",
      definition: "Paradero con mayor cantidad de recorridos dentro de la comuna.",
      valueA: a.topStop ? `${a.topStop.name ?? a.topStop.code} (${a.topStop.routes})` : null,
      valueB: b.topStop ? `${b.topStop.name ?? b.topStop.code} (${b.topStop.routes})` : null,
      formattedA: a.topStop ? `${a.topStop.name ?? a.topStop.code} (${a.topStop.routes})` : "—",
      formattedB: b.topStop ? `${b.topStop.name ?? b.topStop.code} (${b.topStop.routes})` : "—",
      delta: "—",
    },
  ];
}

export function sharedRoutesBetweenComunas(
  routes: ServingRoute[],
  comunaA: string,
  comunaB: string,
): { code: string; operator: string | null; color: string | null }[] {
  if (comunaA === comunaB) return [];
  return routes
    .filter((r) => r.comunas.includes(comunaA) && r.comunas.includes(comunaB))
    .map((r) => ({ code: r.code, operator: r.operator, color: r.color }));
}
