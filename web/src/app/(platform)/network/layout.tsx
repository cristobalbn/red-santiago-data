import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { NETWORK_PAGES } from "@/config/navigation";
import { ActiveAnalysisTabs, AnalysisTabs } from "@/features/network/components/analysis-tabs";
import { NetworkFilterBarServer } from "@/features/network/components/network-filter-bar-server";
import { hasPermission } from "@/server/auth/permissions";
import { getCurrentUser } from "@/server/auth/session";

async function GrantedAnalysisTabs() {
  const user = await getCurrentUser();
  const allowed = NETWORK_PAGES.filter(({ permission }) => user && hasPermission(user.permissions, permission));
  return <ActiveAnalysisTabs allowed={allowed.map(({ href }) => href)} />;
}

export default function NetworkLayout({ children }: LayoutProps<"/network">) {
  return (
    <>
      <PageHeader
        title="Análisis de la red"
        description="Cómo se reparte el servicio de buses en Santiago: dónde se concentra, quién lo opera y a qué horas funciona."
      >
        {/* Tabs depend on the session and the URL; the shell prerenders without them. */}
        <Suspense fallback={<AnalysisTabs pathname={null} allowed={[]} />}>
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
