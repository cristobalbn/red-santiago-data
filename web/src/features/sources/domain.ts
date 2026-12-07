import type { RunStats } from "@/features/pipelines/domain";

type LastRun = { status: string; stats: Partial<RunStats> } | null;

/**
 * What can be said when the last run lists no problem routes. An empty list only
 * means "no problems" if the run finished successfully and reported the list.
 */
export function describeNoProblems(lastRun: LastRun): { isClean: boolean; message: string } {
  const unknown = (reason: string) => ({ isClean: false, message: `Estado desconocido: ${reason}.` });
  if (!lastRun) return unknown("no hay ejecuciones registradas");
  if (lastRun.status === "running") return unknown("la última ingesta sigue en curso");
  if (lastRun.status !== "succeeded") return unknown("la última ingesta no terminó correctamente");
  if (!lastRun.stats.failedRoutes) return unknown("la última ingesta no informa el detalle por recorrido");
  return { isClean: true, message: "Sin problemas en la última ingesta." };
}
