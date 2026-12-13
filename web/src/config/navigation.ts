import {
  Activity,
  BookOpen,
  ClipboardCheck,
  Database,
  LayoutDashboard,
  MessageCircle,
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
  /** Sub-pages with their own permission: the section shows if any is granted. */
  pages?: readonly { href: string; permission: Permission }[];
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const HOME_HREF = "/network";

/** The tabs of the network analysis, each with its own permission. */
export const NETWORK_PAGES = [
  { href: "/network", label: "Resumen", permission: VIEW_PERMISSIONS.network },
  { href: "/network/compare", label: "Comparar", permission: VIEW_PERMISSIONS.networkCompare },
  { href: "/network/stops", label: "Paraderos", permission: VIEW_PERMISSIONS.networkStops },
  { href: "/network/routes", label: "Recorridos", permission: VIEW_PERMISSIONS.networkRoutes },
  { href: "/network/operators", label: "Empresas", permission: VIEW_PERMISSIONS.networkOperators },
  { href: "/network/times", label: "Tiempos", permission: VIEW_PERMISSIONS.networkTimes },
] as const;

export const navigation: NavGroup[] = [
  {
    label: "Transporte",
    items: [
      {
        title: "Análisis de la red",
        href: HOME_HREF,
        icon: MapIcon,
        permission: VIEW_PERMISSIONS.network,
        pages: NETWORK_PAGES,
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
      {
        title: "Asistente",
        href: "/assistant",
        icon: MessageCircle,
        permission: PERMISSIONS.assistant,
        description: "Preguntas en lenguaje natural sobre los datos que ya puedes ver.",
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
        title: "Revisión",
        href: "/quarantine",
        icon: ClipboardCheck,
        permission: PERMISSIONS.reviewQuarantine,
        description: "Revisa los cambios de la red que quedaron en cuarentena.",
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

/** Where each section the user may open starts: the first of its pages that is granted. */
export function visibleNavHrefs(permissions: readonly string[]): string[] {
  return navItems.flatMap(({ href, permission, pages = [{ href, permission }] }) => {
    const page = pages.find((candidate) => hasPermission(permissions, candidate.permission));
    return page ? [page.href] : [];
  });
}

/** The link of a section among the visible ones, if the user may open it. */
export function landingHref(item: NavItem, hrefs: readonly string[]): string | undefined {
  return (item.pages ?? [item]).find((page) => hrefs.includes(page.href))?.href;
}

/** Every page that can be granted, as labelled in Administration. */
export const PAGE_OPTIONS: { code: Permission; title: string }[] = navItems
  .filter(({ permission }) => permission !== PERMISSIONS.manageUsers && permission !== PERMISSIONS.reviewQuarantine && permission !== PERMISSIONS.assistant)
  .flatMap((item): { code: Permission; title: string }[] => item.pages
    ? NETWORK_PAGES.map(({ permission, label }) => ({ code: permission, title: `${item.title} · ${label}` }))
    : [{ code: item.permission, title: item.permission === PERMISSIONS.query ? "Explorador SQL" : item.title }]);

export function findNavItem(href: string): NavItem {
  const item = navItems.find((candidate) => candidate.href === href);
  if (!item) throw new Error(`Unknown navigation href: ${href}`);
  return item;
}

export { isActive } from "@/lib/is-active";
