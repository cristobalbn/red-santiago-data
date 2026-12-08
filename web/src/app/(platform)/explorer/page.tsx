import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { SqlExplorer } from "@/features/explorer/components/sql-explorer";
import { PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";

export const metadata: Metadata = { title: "Explorador" };

async function ExplorerGate() {
  await requireView(PERMISSIONS.query);
  return <SqlExplorer />;
}

export default function ExplorerPage() {
  return (
    <>
      <PageHeader
        title="Explorador"
        description="Consultas SQL de solo lectura sobre las tablas Silver y Gold con Amazon Athena."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <ExplorerGate />
      </Suspense>
    </>
  );
}
