"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BusFront, ChevronRight } from "lucide-react";
import { type ReactNode, Suspense, useId } from "react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { isActive } from "@/lib/is-active";

/**
 * Built on the server with the granted sections only: importing the navigation
 * config here would ship every page name to every browser.
 */
export type NavLinkGroup = {
  label: string;
  items: { title: string; section: string; link: string; icon: ReactNode; pending?: number }[];
};

type VisibleNavigation = { groups: readonly NavLinkGroup[] };

/** Navigation groups; `pathname` is null while the URL is not yet known (prerender). */
function NavGroups({ groups, pathname }: VisibleNavigation & { pathname: string | null }) {
  const { isMobile, setOpenMobile } = useSidebar();
  const groupId = useId();

  return groups.map((group, index) => (
    <SidebarGroup key={group.label} className="py-2.5" role="group" aria-labelledby={`${groupId}-${index}`}>
      <SidebarGroupLabel id={`${groupId}-${index}`} className="text-[0.75rem] font-medium text-muted-foreground">
        {group.label}
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="gap-1">
          {group.items.map((item) => {
            const pendingLabel = item.pending === undefined ? undefined
              : item.pending === 1 ? "1 caso pendiente" : `${item.pending} casos pendientes`;
            return (
              <SidebarMenuItem key={item.section}>
                <SidebarMenuButton
                  tooltip={pendingLabel ? `${item.title} (${pendingLabel})` : item.title}
                  isActive={pathname !== null && isActive(pathname, item.section)}
                  className="relative h-8 text-[0.875rem] data-active:bg-sidebar-accent data-active:font-semibold data-active:shadow-surface data-active:[&_svg]:text-identity-accent data-active:before:absolute data-active:before:inset-y-2.5 data-active:before:start-0 data-active:before:w-0.5 data-active:before:rounded-full data-active:before:bg-identity-accent group-data-[collapsible=icon]:before:hidden motion-safe:transition-colors motion-reduce:transition-none"
                  render={
                    <Link
                      href={item.link}
                      prefetch={false}
                      aria-current={pathname === item.link ? "page" : undefined}
                      onNavigate={() => {
                        if (isMobile) setOpenMobile(false);
                      }}
                    />
                  }
                >
                  {item.icon}
                  <span>{item.title}</span>
                </SidebarMenuButton>
                {item.pending !== undefined && (
                  <SidebarMenuBadge aria-label={pendingLabel}>{item.pending}</SidebarMenuBadge>
                )}
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  ));
}

function ActiveNavGroups({ groups }: VisibleNavigation) {
  return <NavGroups groups={groups} pathname={usePathname()} />;
}

export function SidebarLinks({ groups }: VisibleNavigation) {
  return (
    <Suspense fallback={<NavGroups groups={groups} pathname={null} />}>
      <ActiveNavGroups groups={groups} />
    </Suspense>
  );
}

export function CurrentSection({ groups }: VisibleNavigation) {
  const pathname = usePathname();
  const section = groups.flatMap((group) => group.items).find((item) => isActive(pathname, item.section));

  return (
    <div className="flex min-w-0 items-center gap-2 text-sm">
      <Link href="/" prefetch={false} className="shrink-0 rounded-sm font-semibold text-foreground md:hidden">
        Red Santiago Data
      </Link>
      {section ? (
        <>
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground md:hidden" aria-hidden />
          <span className="truncate font-medium text-muted-foreground">{section.title}</span>
        </>
      ) : null}
    </div>
  );
}

export function AppSidebar({ links, footer }: { links: ReactNode; footer?: ReactNode }) {
  return (
    <Sidebar collapsible="icon" expandOnHover>
      <SidebarHeader className="py-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              className="group-data-[collapsible=icon]:h-12!"
              tooltip="Red Santiago Data"
              render={<Link href="/" prefetch={false} aria-label="Red Santiago Data" />}
            >
              <div className="relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <BusFront className="size-[1.125rem]" aria-hidden />
                <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-identity-accent ring-2 ring-sidebar" />
              </div>
              <span className="truncate text-[0.9375rem] leading-none font-semibold tracking-tight text-foreground group-data-[collapsible=icon]:hidden">
                Red Santiago Data
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <nav aria-label="Navegación principal">
          {links}
        </nav>
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border">{footer}</SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
