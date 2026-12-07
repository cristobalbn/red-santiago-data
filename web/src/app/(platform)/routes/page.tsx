import { Route } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { PublicationMetaBar } from "@/features/network/components/publication-meta";
import { RouteFinder } from "@/features/network/components/route-finder";
import { getNetworkPublicationMeta, listNetworkRoutes } from "@/features/network/server/queries";
import { formatNumber } from "@/lib/format";
import { hasPermission, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { getCurrentUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Recorridos" };

async function Routes() {
  const [routes, meta, user] = await Promise.all([
    listNetworkRoutes(),
    getNetworkPublicationMeta(VIEW_PERMISSIONS.routes),
    getCurrentUser(),
  ]);
  if (routes.length === 0) {
    return (
      <EmptyState
        icon={Route}
        title="Aún no hay recorridos"
        description="La red aparecerá cuando el pipeline diario publique su primera versión."
      />
    );
  }
  const canExport = Boolean(user && hasPermission(user.permissions, VIEW_PERMISSIONS.network));
  return (
    <>
      {meta ? (
        <div className="mb-3">
          <PublicationMetaBar
            publishedAt={meta.publishedAt}
            isStale={meta.isStale}
            scope={`Alcance: ${formatNumber(meta.totalListedRoutes)} recorridos listados en la publicación confirmada.`}
          />
        </div>
      ) : null}
      <RouteFinder routes={routes} canExport={canExport} />
    </>
  );
}

export default function RoutesPage() {
  return (
    <>
      <PageHeader
        title="Recorridos"
        description="Busca un recorrido para ver su trazado, sus paraderos, sus horarios y dónde combina con otros."
      />
      <Suspense
        fallback={
          <div aria-busy="true" className="flex flex-col gap-3">
            <Skeleton className="h-28 rounded-2xl" />
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-40 rounded-2xl" />
              ))}
            </div>
          </div>
        }
      >
        <Routes />
      </Suspense>
    </>
  );
}
