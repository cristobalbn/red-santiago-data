import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { ActiveAnalysisTabs, AnalysisTabs } from "@/features/network/components/analysis-tabs";
import { NetworkFilterBarServer } from "@/features/network/components/network-filter-bar-server";

export default function NetworkLayout({ children }: LayoutProps<"/network">) {
  return (
    <>
      <PageHeader
        title="Análisis de la red"
        description="Cómo se reparte el servicio de buses en Santiago: dónde se concentra, quién lo opera y a qué horas funciona."
      >
        {/* The active tab depends on the URL; the shell prerenders without it. */}
        <Suspense fallback={<AnalysisTabs pathname={null} />}>
          <ActiveAnalysisTabs />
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
