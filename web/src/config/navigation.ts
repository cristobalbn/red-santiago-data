import {
  Activity,
  BookOpen,
  Database,
  LayoutDashboard,
  type LucideIcon,
  Map as MapIcon,
  Route,
  Settings,
  ShieldCheck,
  Table2,
  Workflow,
} from "lucide-react";

import { hasPermission, PERMISSIONS, type Permission, VIEW_PERMISSIONS } from "@/server/auth/permissions";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  description: string;
  permission: Permission;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const HOME_HREF = "/network";

export const navigation: NavGroup[] = [
  {
    label: "Transporte",
    items: [
      {
        title: "Análisis de la red",
        href: HOME_HREF,
        icon: MapIcon,
        permission: VIEW_PERMISSIONS.network,
        description: "Intensidad de servicio, operadores, comunas y horarios de la red vigente.",
      },
      {
        title: "Recorridos",
        href: "/routes",
        icon: Route,
        permission: VIEW_PERMISSIONS.routes,
        description: "Trazado, paraderos, horarios y combinaciones de cada recorrido.",
      },
    ],
  },
  {
    label: "Datos",
    items: [
      {
        title: "Catálogo",
        href: "/catalog",
        icon: BookOpen,
        permission: VIEW_PERMISSIONS.catalog,
        description: "Datasets por capa, esquemas y ubicación en el data lake.",
      },
      {
        title: "Explorador",
        href: "/explorer",
        icon: Table2,
        permission: PERMISSIONS.query,
        description: "Consulta de tablas analíticas mediante Athena.",
      },
    ],
  },
  {
    label: "Operación",
    items: [
      {
        title: "Actividad de ingesta",
        href: "/overview",
        icon: LayoutDashboard,
        permission: VIEW_PERMISSIONS.overview,
        description: "Actividad, cambios y antigüedad de los barridos.",
      },
      {
        title: "Pipelines",
        href: "/pipelines",
        icon: Workflow,
        permission: VIEW_PERMISSIONS.pipelines,
        description: "Definiciones, ejecuciones e historial de los pipelines.",
      },
      {
        title: "Fuentes",
        href: "/sources",
        icon: Database,
        permission: VIEW_PERMISSIONS.sources,
        description: "Fuentes de datos conectadas y su última ingesta.",
      },
      {
        title: "Monitoreo",
        href: "/monitoring",
        icon: Activity,
        permission: VIEW_PERMISSIONS.monitoring,
        description: "Duraciones, errores y actividad reciente.",
      },
      {
        title: "Calidad",
        href: "/quality",
        icon: ShieldCheck,
        permission: VIEW_PERMISSIONS.quality,
        description: "Reglas de calidad, resultados y tendencias.",
      },
    ],
  },
  {
    label: "Administración",
    items: [
      {
        title: "Usuarios y auditoría",
        href: "/admin",
        icon: Settings,
        permission: PERMISSIONS.manageUsers,
        description: "Usuarios, roles, permisos y auditoría.",
      },
    ],
  },
];

export const navItems: NavItem[] = navigation.flatMap((group) => group.items);

export function visibleNavHrefs(permissions: readonly string[]): string[] {
  return navItems
    .filter(({ permission }) => hasPermission(permissions, permission))
    .map(({ href }) => href);
}

export function findNavItem(href: string): NavItem {
  const item = navItems.find((candidate) => candidate.href === href);
  if (!item) throw new Error(`Unknown navigation href: ${href}`);
  return item;
}

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
