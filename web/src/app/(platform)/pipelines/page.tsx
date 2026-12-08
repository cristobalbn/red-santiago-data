import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { LoadPanel } from "@/features/pipelines/components/load-panel";
import { PipelinePhases } from "@/features/pipelines/components/pipeline-phases";
import { RunDiagnostics } from "@/features/pipelines/components/run-diagnostics";
import { RunsTable } from "@/features/pipelines/components/runs-table";

export const metadata: Metadata = { title: "Pipelines" };

export default function PipelinesPage() {
  return (
    <>
      <PageHeader
        title="Pipelines"
        description="Fases del último barrido de red.cl, historial de ejecuciones y su diagnóstico."
      />
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-2xl" />}>
        <LoadPanel />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-2xl" />}>
        <PipelinePhases />
        <RunsTable />
        <RunDiagnostics />
      </Suspense>
    </>
  );
}
