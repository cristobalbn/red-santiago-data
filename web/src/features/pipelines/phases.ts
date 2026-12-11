/**
 * Phases of the daily pipeline, derived from what each step leaves behind:
 * serving/runs.json (ingestion), Glue job runs (Silver), dbt test documents
 * (Gold) and serving/network/meta.json (publication). Pure.
 *
 * Without a common id (older data), Silver and Gold are matched to a sweep by
 * time window. When the evidence carries `built_from_run` (decision 035) the
 * match is exact and the window is ignored. Whatever cannot be matched is
 * reported as unknown.
 */

import { isStale, runOutcome, type RunStats } from "./domain";

export type PhaseStatus = "success" | "partial" | "failed" | "running" | "stale" | "unknown" | "skipped";

export type Phase = {
  key: "ingestion" | "silver" | "gold" | "publication";
  name: string;
  status: PhaseStatus;
  summary: string;
  at: Date | null;
};

export type PhaseRun = { id?: string; status: string; startedAt: Date; finishedAt: Date | null; stats: Partial<RunStats> };
export type SilverAttempt = {
  id: string;
  state: string;
  startedAt: Date | null;
  error: string | null;
  /** Sweep (or execution) id that originated the rebuild, when recorded. */
  builtFromRun?: string | null;
};
export type GoldEvaluation = {
  invocationId: string;
  builtFromRun?: string | null;
  checkedAt: Date;
  total: number;
  failed: number;
  warnings: number;
  skipped: number;
  /** Messages of failed tests; only filled for users who may see diagnostics. */
  errors: string[];
};

export type Window = { from: Date; to: Date };

const DAY_MS = 24 * 60 * 60 * 1000;
/** Same limit the finalizer applies before closing an incomplete sweep as failed. */
const SWEEP_LIMIT_MS = 2 * 60 * 60 * 1000;
const FAILED_STATES = new Set(["FAILED", "ERROR", "TIMEOUT", "STOPPED", "EXPIRED"]);
const ACTIVE_STATES = new Set(["STARTING", "RUNNING", "STOPPING", "WAITING"]);

/** From the sweep's start until the next sweep, at most one day. */
export function runWindow(run: PhaseRun, nextStartedAt?: Date): Window {
  const dayLater = run.startedAt.getTime() + DAY_MS;
  return { from: run.startedAt, to: new Date(Math.min(dayLater, nextStartedAt?.getTime() ?? dayLater)) };
}

/**
 * Evidence belonging to a sweep: with an id, only an exact match; without one,
 * the time window (an id-less item inside the window of a sweep is still ours).
 */
export function evidenceOf<T extends { builtFromRun?: string | null }>(
  items: T[],
  at: (item: T) => Date | null,
  run: PhaseRun,
  window: Window,
): T[] {
  if (!run.id) return inWindow(items.filter((item) => !item.builtFromRun), at, window);
  const exact = items.filter((item) => item.builtFromRun === run.id);
  const dated = inWindow(items.filter((item) => !item.builtFromRun), at, window);
  return [...exact, ...dated].sort((a, b) => (at(a)?.getTime() ?? 0) - (at(b)?.getTime() ?? 0));
}

/** Items inside the window, oldest first. */
export function inWindow<T>(items: T[], at: (item: T) => Date | null, { from, to }: Window): T[] {
  return items
    .flatMap((item) => {
      const date = at(item);
      return date && date >= from && date < to ? [{ item, time: date.getTime() }] : [];
    })
    .sort((a, b) => a.time - b.time)
    .map(({ item }) => item);
}

function changesOf({ stats }: PhaseRun): number | null {
  return stats.new === undefined || stats.changed === undefined ? null : stats.new + stats.changed;
}

type Result = Pick<Phase, "status" | "summary" | "at">;
const result = (status: PhaseStatus, summary: string, at: Date | null = null): Result => ({ status, summary, at });

/** `run` is undefined when the history could not be read and null when it is empty. */
function ingestionPhase(run: PhaseRun | null | undefined, now: number): Result {
  if (run === undefined) return result("unknown", "No se pudo leer el historial publicado.");
  if (run === null) return result("unknown", "No hay barridos registrados.");
  const at = run.finishedAt ?? run.startedAt;
  if (run.status === "running") {
    return now - run.startedAt.getTime() > SWEEP_LIMIT_MS
      ? result("unknown", "Figura en curso desde hace más de 2 horas y nadie lo cerró.", at)
      : result("running", "Barrido en curso.", at);
  }
  if (run.status === "failed" || run.status === "aborted") {
    return result("failed", run.status === "aborted" ? "Barrido abortado." : "Barrido fallido.", at);
  }
  if (run.status !== "succeeded") return result("unknown", "Estado del barrido no reconocido.", at);

  const partial = runOutcome(run) === "partial";
  const errors = (run.stats.fetchErrors ?? 0) + (run.stats.contractErrors ?? 0);
  const detail = !partial
    ? "Barrido terminado."
    : errors > 0 ? `Terminó con ${errors} recorrido(s) con error.` : "Terminó sin procesar todos los recorridos.";
  if (isStale(at, now)) return result("stale", `${detail} No hay barridos recientes.`, at);
  return result(partial ? "partial" : "success", detail, at);
}

function silverPhase(run: PhaseRun | null | undefined, attempts: SilverAttempt[] | null): Result {
  if (!run) return result("unknown", "No hay un barrido con el cual relacionarla.");
  if (run.status === "running") return result("unknown", "El barrido aún no termina.");
  if (!attempts) return result("unknown", "No se pudo leer el historial de Glue.");
  const matched = evidenceOf(attempts, (attempt) => attempt.startedAt, run, runWindow(run));
  const last = matched.at(-1);
  if (!last) {
    const changes = changesOf(run);
    if (changes === 0) return result("skipped", "El barrido no detectó cambios.");
    return result("unknown", changes === null
      ? "El barrido no informa si hubo cambios y no hay una ejecución de Glue asociada."
      : "Hubo cambios, pero no se encontró una ejecución de Glue asociada.");
  }
  const tries = matched.length > 1 ? ` (${matched.length} intentos)` : "";
  if (last.state === "SUCCEEDED") return result("success", `Job de Glue terminado${tries}.`, last.startedAt);
  if (FAILED_STATES.has(last.state)) return result("failed", `Job de Glue sin éxito${tries}.`, last.startedAt);
  if (ACTIVE_STATES.has(last.state)) return result("running", `Job de Glue en curso${tries}.`, last.startedAt);
  return result("unknown", "Estado del job de Glue no reconocido.", last.startedAt);
}

function goldPhase(run: PhaseRun | null | undefined, silver: Result, evaluations: GoldEvaluation[] | null): Result {
  if (!run) return result("unknown", "No hay un barrido con el cual relacionarla.");
  if (run.status === "running") return result("unknown", "El barrido aún no termina.");
  if (!evaluations) return result("unknown", "No se pudieron leer los resultados de dbt.");
  const last = evidenceOf(evaluations, (evaluation) => evaluation.checkedAt, run, runWindow(run)).at(-1);
  if (!last) {
    if (silver.status === "failed") return result("skipped", "No se ejecuta cuando Silver falla.");
    if (silver.status === "skipped" || changesOf(run) === 0) return result("skipped", "El barrido no detectó cambios.");
    return result("unknown", "No se encontraron resultados de dbt asociados.");
  }
  if (last.failed > 0) return result("failed", `${last.failed} de ${last.total} pruebas de dbt fallaron.`, last.checkedAt);
  if (last.skipped > 0) return result("partial", `dbt omitió ${last.skipped} prueba(s).`, last.checkedAt);
  if (last.total === 0) return result("unknown", "La construcción no informa pruebas.", last.checkedAt);
  const warnings = last.warnings > 0 ? `, ${last.warnings} con advertencia` : "";
  return result("success", `${last.total} pruebas de dbt sin fallas${warnings}.`, last.checkedAt);
}

/** `builtAt` is undefined when the marker could not be read and null when there is none. */
function publicationPhase(
  run: PhaseRun | null | undefined,
  builtAt: Date | null | undefined,
  buildFailed: boolean,
  now: number,
  publishedFrom: Origin,
): Result {
  if (builtAt === undefined) return result("unknown", "No se pudo leer la publicación de la red.");
  if (builtAt === null) return result("unknown", "No hay una publicación de la red registrada.");
  if (run?.status === "running") return result("running", "Pendiente del cierre del barrido.", builtAt);
  if (publishedFrom.kind === "manual") return result("unknown", "Publicada por una reconstrucción manual; no corresponde a ningún barrido.", builtAt);
  if (publishedFrom.kind === "unknown") return result("unknown", "La publicación indica un origen que no corresponde a ningún barrido conocido.", builtAt);
  if (run && publishedFrom.kind === "sweep") {
    if (publishedFrom.runId !== run.id) return result("stale", "La red publicada proviene de un barrido anterior.", builtAt);
    if (buildFailed) return result("partial", "Publicada tras un fallo previo: puede contener datos anteriores.", builtAt);
    return result("success", "Red publicada con los datos de este barrido.", builtAt);
  }
  if (run && builtAt < (run.finishedAt ?? run.startedAt)) {
    return result("stale", "La red publicada es anterior al último barrido.", builtAt);
  }
  if (buildFailed) return result("partial", "Publicada tras un fallo previo: puede contener datos anteriores.", builtAt);
  if (isStale(builtAt, now)) return result("stale", "La red publicada no se renueva hace más de 2 días.", builtAt);
  if (!run) return result("unknown", "Hay una red publicada, pero no un barrido con el cual compararla.", builtAt);
  return result("success", "Red publicada después del último barrido.", builtAt);
}

/** What originated a rebuild (decision 035). "none": no id recorded, so the time window applies. */
export type Origin =
  | { kind: "none" }
  | { kind: "sweep"; runId: string }
  | { kind: "manual" }
  | { kind: "unknown" };

/** The known origin of an id: a listed sweep, a forced execution, or neither. */
export function resolveOrigin(
  id: string | null | undefined,
  { sweepIds, lastBuild }: { sweepIds: string[]; lastBuild?: { id: string; source: "sweep" | "execution" } | null },
): Origin {
  if (!id) return { kind: "none" };
  if (lastBuild?.id === id && lastBuild.source === "execution") return { kind: "manual" };
  if (sweepIds.includes(id)) return { kind: "sweep", runId: id };
  return { kind: "unknown" };
}

/** `null` evidence means the read failed; the other phases are still reported. */
export function buildPhases({ run, attempts, evaluations, builtAt, publishedFrom = { kind: "none" }, now }: {
  run: PhaseRun | null | undefined;
  attempts: SilverAttempt[] | null;
  evaluations: GoldEvaluation[] | null;
  builtAt: Date | null | undefined;
  publishedFrom?: Origin;
  now: number;
}): Phase[] {
  const silver = silverPhase(run, attempts);
  const gold = goldPhase(run, silver, evaluations);
  const buildFailed = silver.status === "failed" || gold.status === "failed";
  return [
    { key: "ingestion", name: "Ingesta", ...ingestionPhase(run, now) },
    { key: "silver", name: "Silver", ...silver },
    { key: "gold", name: "Gold", ...gold },
    { key: "publication", name: "Publicación", ...publicationPhase(run, builtAt, buildFailed, now, publishedFrom) },
  ];
}
