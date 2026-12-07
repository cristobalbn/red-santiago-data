import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { SqlExplorer } from "@/features/explorer/components/sql-explorer";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Explorador" };

async function ExplorerGate() {
  const user = await requireUser();
  return hasPermission(user.permissions, PERMISSIONS.query) ? (
    <SqlExplorer />
  ) : (
    <EmptyState icon={ShieldAlert} title="Sin acceso" description="Necesitas permiso para consultar datos. Pide acceso a un administrador." />
  );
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
