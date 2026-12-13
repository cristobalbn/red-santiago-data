import type { Metadata } from "next";
import { Suspense } from "react";

import { NetworkOverview, NetworkOverviewSkeleton } from "@/features/network/components/network-overview";
import { NetworkTrends } from "@/features/network/components/network-trends";
import { parseNetworkFilters } from "@/features/network/filters";

export const metadata: Metadata = { title: "Análisis de la red" };

async function FilteredNetworkTrends({
  searchParams,
}: {
  searchParams: PageProps<"/network">["searchParams"];
}) {
  const filters = parseNetworkFilters(await searchParams);
  return <NetworkTrends filters={filters} />;
}

async function FilteredNetworkOverview({
  searchParams,
}: {
  searchParams: PageProps<"/network">["searchParams"];
}) {
  const filters = parseNetworkFilters(await searchParams);
  return <NetworkOverview filters={filters} />;
}

export default function NetworkPage(props: PageProps<"/network">) {
  return (
    <>
      <Suspense fallback={<NetworkOverviewSkeleton />}>
        <FilteredNetworkOverview searchParams={props.searchParams} />
      </Suspense>
      <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Cargando historial de recorridos…</p>}>
        <FilteredNetworkTrends searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
