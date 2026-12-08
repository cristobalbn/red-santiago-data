import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminOverview } from "@/features/admin/components/admin-overview";
import { PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";

export const metadata: Metadata = { title: "Administración" };

async function AdminGate() {
  await requireView(PERMISSIONS.manageUsers);
  return <AdminOverview />;
}

export default function AdminPage() {
  return (
    <>
      <PageHeader title="Administración" description="Usuarios, roles y auditoría de la plataforma." />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <AdminGate />
      </Suspense>
    </>
  );
}
