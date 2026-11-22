import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { MonitoringOverview } from "@/features/monitoring/components/monitoring-overview";

export const metadata: Metadata = { title: "Monitoreo" };

export default function MonitoringPage() {
  return (
    <>
      <PageHeader
        title="Monitoreo"
        description="Señales en vivo de AWS (SQS y Glue) y comportamiento histórico de las ingestas."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <MonitoringOverview />
      </Suspense>
    </>
  );
}
