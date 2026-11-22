import { ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminOverview } from "@/features/admin/components/admin-overview";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Administración" };

async function AdminGate() {
  const user = await requireUser();
  if (!hasPermission(user.permissions, PERMISSIONS.manageUsers)) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Sin acceso"
        description="Esta sección es solo para administradores. Pide a un administrador que cambie tu rol."
      />
    );
  }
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
