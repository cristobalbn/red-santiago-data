/** Permission catalogue and default roles. Authorization is enforced on the server. */

export const PERMISSIONS = {
  sync: "platform:sync",
  query: "explorer:query",
  manageUsers: "admin:users",
  viewAudit: "admin:audit",
} as const;

export const VIEW_PERMISSIONS = {
  network: "network:view",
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
    permissions: [PERMISSIONS.sync, PERMISSIONS.query, ...defaultViews],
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

export function hasPermission(granted: readonly string[], required: Permission): boolean {
  return granted.includes(required);
}
