import { Scale } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { TabSkeleton } from "@/features/network/components/analysis/tab-pages";
import { NetworkComparisonView } from "@/features/network/components/network-comparison";
import { PublicationMetaBar } from "@/features/network/components/publication-meta";
import type { CompareMode } from "@/features/network/compare";
import { buildExportUrl, parseNetworkFilters } from "@/features/network/filters";
import { getNetworkComparison } from "@/features/network/server/queries";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { can } from "@/server/auth/session";

export const metadata: Metadata = { title: "Comparar · Análisis de la red" };

function readString(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

async function ComparisonTab({
  searchParams,
}: {
  searchParams: PageProps<"/network/compare">["searchParams"];
}) {
  const params = await searchParams;
  const filters = parseNetworkFilters(params);
  const rawMode = readString(params.mode);
  const mode: CompareMode = rawMode === "operators" ? "operators" : "comunas";
  const a = readString(params.a);
  const b = readString(params.b);

  const data = await getNetworkComparison({ mode, a, b, filters });
  if (!data) {
    return (
      <EmptyState
        icon={Scale}
        title="Datos de la red no disponibles"
        description="No hay una publicación confirmada de recorridos para comparar."
      />
    );
  }

  const scopeNotes: string[] = [];
  if (mode === "operators" && filters.comuna) scopeNotes.push(`comuna «${filters.comuna}»`);
  if (mode === "comunas" && filters.operator) scopeNotes.push(`operador «${filters.operator}»`);
  const scope = scopeNotes.length
    ? `Alcance de comparación: ${scopeNotes.join(" · ")}.`
    : "Alcance de comparación: toda la red publicada.";

  const exportHref = data.selectedA && data.selectedB
    ? buildExportUrl("compare", filters, { mode: data.mode, a: data.selectedA, b: data.selectedB })
    : undefined;

  return (
    <>
      <PublicationMetaBar
        publishedAt={data.publishedAt}
        isStale={data.isStale}
        scope={scope}
        exportHref={exportHref}
        exportLabel="Exportar comparación CSV"
      />
      <NetworkComparisonView data={data} canOpenRoutes={await can(VIEW_PERMISSIONS.routes)} />
    </>
  );
}

export default function ComparePage(props: PageProps<"/network/compare">) {
  return (
    <Suspense fallback={<TabSkeleton />}>
      <ComparisonTab searchParams={props.searchParams} />
    </Suspense>
  );
}
