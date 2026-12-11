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
        description="Alarmas de CloudWatch, señales de SQS y Glue e historial de ingestas."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <MonitoringOverview />
      </Suspense>
    </>
  );
}
