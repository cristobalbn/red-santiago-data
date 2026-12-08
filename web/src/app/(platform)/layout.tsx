import { Suspense } from "react";

import { AppSidebar, CurrentSection, type NavLinkGroup, SidebarLinks } from "@/components/layout/app-sidebar";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { landingHref, navigation, visibleNavHrefs } from "@/config/navigation";
import { getCurrentUser } from "@/server/auth/session";

async function getNavigationGroups(): Promise<NavLinkGroup[]> {
  const user = await getCurrentUser();
  const hrefs = visibleNavHrefs(user?.permissions ?? []);
  return navigation.map((group) => ({
    label: group.label,
    items: group.items.flatMap((item) => {
      const link = landingHref(item, hrefs);
      return link ? [{ title: item.title, section: item.href, link, icon: <item.icon aria-hidden /> }] : [];
    }),
  })).filter(({ items }) => items.length > 0);
}

async function PlatformSidebarLinks() {
  return <SidebarLinks groups={await getNavigationGroups()} />;
}

async function PlatformCurrentSection() {
  return <CurrentSection groups={await getNavigationGroups()} />;
}

export default function PlatformLayout({ children }: LayoutProps<"/">) {
  return (
    // Collapsed to icons by default; it expands on hover and the header button pins it open.
    <SidebarProvider defaultOpen={false}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:outline-2 focus:outline-ring"
      >
        Saltar al contenido
      </a>
      <AppSidebar
        links={
          <Suspense fallback={<SidebarLinks groups={[]} />}>
            <PlatformSidebarLinks />
          </Suspense>
        }
        footer={
          <Suspense fallback={null}>
            <UserMenu />
          </Suspense>
        }
      />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b border-border/70 bg-background/75 px-4 backdrop-blur-xl backdrop-saturate-150 md:px-8">
          <SidebarTrigger className="-ml-1" aria-label="Abrir o fijar el menú de navegación" />
          <span aria-hidden className="h-4 w-px bg-border" />
          <Suspense fallback={<span className="text-sm text-muted-foreground md:sr-only">Red Santiago Data</span>}>
            <PlatformCurrentSection />
          </Suspense>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="mx-auto flex w-full max-w-[88rem] flex-1 flex-col px-4 pt-7 pb-14 md:px-8 md:pt-10">
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
