import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { SourcesOverview } from "@/features/sources/components/sources-overview";

export const metadata: Metadata = { title: "Fuentes" };

export default function SourcesPage() {
  return (
    <>
      <PageHeader
        title="Fuentes"
        description="Fuentes de datos conectadas, su configuración y el resultado de sus ingestas."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <SourcesOverview />
      </Suspense>
    </>
  );
}
