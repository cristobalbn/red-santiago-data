import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { QualityOverview } from "@/features/quality/components/quality-overview";

export const metadata: Metadata = { title: "Calidad" };

export default function QualityPage() {
  return (
    <>
      <PageHeader
        title="Calidad"
        description="Resultados de los tests de dbt sobre Silver y Gold en cada construcción."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <QualityOverview />
      </Suspense>
    </>
  );
}
