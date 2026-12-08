import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { buttonVariants } from "@/components/ui/button";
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
      <PageHeader
        title="Administración"
        description="Usuarios, roles y auditoría de la plataforma."
        actions={<Link href="/admin/security" className={buttonVariants({ variant: "outline" })}>Mi segundo factor</Link>}
      />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <AdminGate />
      </Suspense>
    </>
  );
}
