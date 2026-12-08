import { Building2, Clock, LayoutGrid, MapPin, Route, Scale } from "lucide-react";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { NETWORK_PAGES } from "@/config/navigation";
import { ActiveAnalysisTabs, AnalysisTabs } from "@/features/network/components/analysis-tabs";
import { NetworkFilterBarServer } from "@/features/network/components/network-filter-bar-server";
import { hasPermission } from "@/server/auth/permissions";
import { getCurrentUser } from "@/server/auth/session";

const TAB_STYLE = {
  "/network": { icon: LayoutGrid, simulated: false },
  "/network/compare": { icon: Scale, simulated: false },
  "/network/stops": { icon: MapPin, simulated: true },
  "/network/routes": { icon: Route, simulated: true },
  "/network/operators": { icon: Building2, simulated: true },
  "/network/times": { icon: Clock, simulated: true },
} as const;

async function GrantedAnalysisTabs() {
  const user = await getCurrentUser();
  const tabs = NETWORK_PAGES
    .filter(({ permission }) => user && hasPermission(user.permissions, permission))
    .map(({ href, label }) => {
      const { icon: Icon, simulated } = TAB_STYLE[href];
      return { href, label, simulated, icon: <Icon className="size-4 group-aria-[current=page]/tab:text-identity-accent" aria-hidden /> };
    });
  return <ActiveAnalysisTabs tabs={tabs} />;
}

export default function NetworkLayout({ children }: LayoutProps<"/network">) {
  return (
    <>
      <PageHeader
        title="Análisis de la red"
        description="Cómo se reparte el servicio de buses en Santiago: dónde se concentra, quién lo opera y a qué horas funciona."
      >
        {/* Tabs depend on the session and the URL; the shell prerenders without them. */}
        <Suspense fallback={<AnalysisTabs pathname={null} tabs={[]} />}>
          <GrantedAnalysisTabs />
        </Suspense>
      </PageHeader>
      <div className="mb-3">
        <Suspense fallback={null}>
          <NetworkFilterBarServer />
        </Suspense>
      </div>
      {children}
    </>
  );
}
