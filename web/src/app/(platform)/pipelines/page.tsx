import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { RunsTable } from "@/features/pipelines/components/runs-table";

export const metadata: Metadata = { title: "Pipelines" };

export default function PipelinesPage() {
  return (
    <>
      <PageHeader
        title="Pipelines"
        description="Ejecuciones del barrido diario de red.cl, cerradas y publicadas por el pipeline."
      />
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-2xl" />}>
        <RunsTable />
      </Suspense>
    </>
  );
}
