/** Permission catalogue and default roles. Authorization is enforced on the server. */

export const PERMISSIONS = {
  sync: "platform:sync",
  query: "explorer:query",
  manageUsers: "admin:users",
  viewAudit: "admin:audit",
  reviewQuarantine: "quarantine:review",
  runLoads: "loads:run",
  assistant: "assistant:use",
} as const;

export const VIEW_PERMISSIONS = {
  network: "network:view",
  networkCompare: "network-compare:view",
  networkStops: "network-stops:view",
  networkRoutes: "network-routes:view",
  networkOperators: "network-operators:view",
  networkTimes: "network-times:view",
  routes: "routes:view",
  overview: "overview:view",
  catalog: "catalog:view",
  quality: "quality:view",
  pipelines: "pipelines:view",
  monitoring: "monitoring:view",
  sources: "sources:view",
} as const;

export type ViewPermission = (typeof VIEW_PERMISSIONS)[keyof typeof VIEW_PERMISSIONS];
export type Permission = ViewPermission | (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const defaultViews = Object.values(VIEW_PERMISSIONS);

export const DEFAULT_ROLES: { name: string; description: string; permissions: Permission[] }[] = [
  {
    name: "admin",
    description: "Acceso completo, incluida la administración de usuarios.",
    permissions: [...Object.values(PERMISSIONS), ...defaultViews],
  },
  {
    name: "analyst",
    description: "Consulta datos con el Explorador SQL.",
    permissions: [PERMISSIONS.sync, PERMISSIONS.query, PERMISSIONS.assistant, ...defaultViews],
  },
  {
    name: "viewer",
    description: "Solo lectura de paneles.",
    permissions: [...defaultViews],
  },
];

/** Roles whose view permissions can be edited from Administration. `admin` is not one. */
export const EDITABLE_ROLES = ["analyst", "viewer"] as const;
export type EditableRole = (typeof EDITABLE_ROLES)[number];

/**
 * What an area (a role created from Administration, based on `analyst`) may hold:
 * pages only, never `admin:*`. The SQL Explorer reads all data, whatever the pages.
 */
export const AREA_PAGES = [...Object.values(VIEW_PERMISSIONS), PERMISSIONS.query] as const;
export type AreaPage = (typeof AREA_PAGES)[number];

export function hasPermission(granted: readonly string[], required: Permission): boolean {
  return granted.includes(required);
}
