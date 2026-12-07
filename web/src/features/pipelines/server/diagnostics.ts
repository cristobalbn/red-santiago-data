import "server-only";

import { hasPermission, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import type { CurrentUser } from "@/server/auth/users";

import type { RunRow } from "./queries";

/** Error messages and per-route detail are diagnostics: they need monitoring:view (decision 027). */
export function canSeeDiagnostics(user: CurrentUser): boolean {
  return hasPermission(user.permissions, VIEW_PERMISSIONS.monitoring);
}

/** Removes diagnostic text on the server, keeping states, counts and route codes. */
export function redactRun(run: RunRow, canDiagnose: boolean): RunRow {
  if (canDiagnose) return run;
  const failedRoutes = run.stats?.failedRoutes?.map((route) => ({ ...route, detail: null }));
  return { ...run, error: null, stats: failedRoutes ? { ...run.stats, failedRoutes } : run.stats };
}
