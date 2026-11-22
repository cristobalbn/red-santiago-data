import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { OverviewKpis, OverviewKpisSkeleton } from "@/features/overview/components/overview-kpis";

export default function OverviewPage() {
  return (
    <>
      <PageHeader
        title="Resumen"
        description="Estado general de la plataforma de datos de la red de buses de Santiago."
      />
      <section aria-label="Indicadores principales" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Suspense fallback={<OverviewKpisSkeleton />}>
          <OverviewKpis />
        </Suspense>
      </section>
    </>
  );
}
