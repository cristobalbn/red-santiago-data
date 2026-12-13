/**
 * Who may reach each URL and Server Action (decision 028). The proxy denies
 * anything not listed here, and `access.test.ts` fails when `src/app` has a
 * page, route handler or action without an entry.
 *
 * Pure and imported with relative paths: the browser tests use it too.
 */
import { PERMISSIONS, type Permission, VIEW_PERMISSIONS } from "../server/auth/permissions";

/** "public": no session. "session": any active user with a role. Otherwise, any of the permissions. */
export type Access = "public" | "session" | readonly Permission[];

const stopViews = [VIEW_PERMISSIONS.network, VIEW_PERMISSIONS.routes] as const;

export const PAGE_ACCESS: Record<string, Access> = {
  "/": "session",
  "/admin": [PERMISSIONS.manageUsers],
  "/admin/security": [PERMISSIONS.manageUsers],
  "/catalog": [VIEW_PERMISSIONS.catalog],
  "/catalog/[database]/[table]": [VIEW_PERMISSIONS.catalog],
  "/explorer": [PERMISSIONS.query],
  "/monitoring": [VIEW_PERMISSIONS.monitoring],
  "/network": [VIEW_PERMISSIONS.network],
  "/network/compare": [VIEW_PERMISSIONS.networkCompare],
  "/network/operators": [VIEW_PERMISSIONS.networkOperators],
  "/network/routes": [VIEW_PERMISSIONS.networkRoutes],
  "/network/stops": [VIEW_PERMISSIONS.networkStops],
  "/network/times": [VIEW_PERMISSIONS.networkTimes],
  "/overview": [VIEW_PERMISSIONS.overview],
  "/pipelines": [VIEW_PERMISSIONS.pipelines],
  "/quality": [VIEW_PERMISSIONS.quality],
  "/quarantine": [PERMISSIONS.reviewQuarantine],
  "/routes": [VIEW_PERMISSIONS.routes],
  "/routes/[code]": [VIEW_PERMISSIONS.routes],
  "/sources": [VIEW_PERMISSIONS.sources],
  "/stops/[code]": stopViews,
};

/** Each CSV needs the permission of the page it is exported from. */
export const EXPORT_PERMISSIONS = {
  overview: VIEW_PERMISSIONS.network,
  compare: VIEW_PERMISSIONS.networkCompare,
  stops: VIEW_PERMISSIONS.networkStops,
  routes: VIEW_PERMISSIONS.networkRoutes,
  operators: VIEW_PERMISSIONS.networkOperators,
  /** The route finder, /routes. */
  finder: VIEW_PERMISSIONS.routes,
} as const;

const EXPORT_PATH = "/api/network/export";
export const DEFAULT_EXPORT_DATASET = "routes";

export const HANDLER_ACCESS: Record<string, Access> = {
  "/api/assistant": [PERMISSIONS.assistant],
  "/api/auth/callback": "public",
  "/api/auth/login": "public",
  "/api/auth/logout": "public",
  "/api/health": "public",
  [EXPORT_PATH]: Object.values(EXPORT_PERMISSIONS),
  "/api/network/lines": [VIEW_PERMISSIONS.network],
  "/api/network/stops/[code]": stopViews,
};

/** The only route handlers that take a POST; each one checks the origin itself. */
export const POST_HANDLERS: ReadonlySet<string> = new Set(["/api/assistant"]);

/** Server Actions, by file under `src`: the only page that may receive them and what they require. */
export const SERVER_ACTIONS: Record<string, { page: string; permission: Permission; names: readonly string[] }> = {
  "features/admin/actions.ts": {
    page: "/admin",
    permission: PERMISSIONS.manageUsers,
    names: [
      "changeRoleAction",
      "createAreaAction",
      "deleteAreaAction",
      "discardInvitationAction",
      "inviteUserAction",
      "retryInvitationAction",
      "setActiveAction",
      "setRoleViewsAction",
      "updateAreaAction",
    ],
  },
  "features/mfa/actions.ts": {
    page: "/admin/security",
    permission: PERMISSIONS.manageUsers,
    names: ["confirmTotpAction", "generateTotpKeyAction", "startMfaSignInAction"],
  },
  "features/explorer/actions.ts": { page: "/explorer", permission: PERMISSIONS.query, names: ["runQueryAction"] },
  "features/quarantine/actions.ts": { page: "/quarantine", permission: PERMISSIONS.reviewQuarantine, names: ["decideQuarantineAction"] },
  "features/pipelines/load-actions.ts": { page: "/pipelines", permission: PERMISSIONS.runLoads, names: ["launchLoadAction"] },
};

export const ACTION_PAGES: ReadonlySet<string> = new Set(Object.values(SERVER_ACTIONS).map(({ page }) => page));
export const LOAD_ACTION_PAGE = SERVER_ACTIONS["features/pipelines/load-actions.ts"];

export type Route = { pattern: string; kind: "page" | "handler"; access: Access };

const matchers = [
  ...Object.entries(PAGE_ACCESS).map(([pattern, access]) => ({ pattern, access, kind: "page" as const })),
  ...Object.entries(HANDLER_ACCESS).map(([pattern, access]) => ({ pattern, access, kind: "handler" as const })),
].map((route) => ({ route, regex: new RegExp(`^${route.pattern.replace(/\[[^\]]+\]/g, "[^/]+")}$`) }));

/** Exact and case sensitive: an encoded or re-cased variant of a path is not a route. */
export function findRoute(pathname: string): Route | null {
  return matchers.find(({ regex }) => regex.test(pathname))?.route ?? null;
}

/** Whether a signed-in user holding `granted` may open the route. */
export function isGranted(route: Route, granted: readonly string[], searchParams: URLSearchParams): boolean {
  if (route.access === "public" || route.access === "session") return true;
  let required = route.access;
  if (route.pattern === EXPORT_PATH) {
    const dataset = searchParams.get("dataset") ?? DEFAULT_EXPORT_DATASET;
    // An unknown dataset reaches the handler (400) only for someone who may export something.
    if (Object.hasOwn(EXPORT_PERMISSIONS, dataset)) required = [EXPORT_PERMISSIONS[dataset as keyof typeof EXPORT_PERMISSIONS]];
  }
  return required.some((permission) => granted.includes(permission));
}
