/** Permission catalogue and default roles. Authorization is enforced on the server. */

export const PERMISSIONS = {
  sync: "platform:sync",
  query: "explorer:query",
  manageUsers: "admin:users",
  viewAudit: "admin:audit",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const DEFAULT_ROLES: { name: string; description: string; permissions: Permission[] }[] = [
  {
    name: "admin",
    description: "Acceso completo, incluida la administración de usuarios.",
    permissions: Object.values(PERMISSIONS),
  },
  {
    name: "analyst",
    description: "Consulta datos y sincroniza ejecuciones.",
    permissions: [PERMISSIONS.sync, PERMISSIONS.query],
  },
  {
    name: "viewer",
    description: "Solo lectura de paneles.",
    permissions: [],
  },
];

export function hasPermission(granted: readonly string[], required: Permission): boolean {
  return granted.includes(required);
}
