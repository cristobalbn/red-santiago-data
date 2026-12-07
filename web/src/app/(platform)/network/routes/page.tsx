import type { Metadata } from "next";
import { Suspense } from "react";

import { RoutesTab, TabSkeleton } from "@/features/network/components/analysis/tab-pages";
import { parseNetworkFilters } from "@/features/network/filters";

export const metadata: Metadata = { title: "Recorridos · Análisis de la red" };

async function FilteredRoutesTab({ searchParams }: { searchParams: PageProps<"/network/routes">["searchParams"] }) {
  return <RoutesTab filters={parseNetworkFilters(await searchParams)} />;
}

export default function Page(props: PageProps<"/network/routes">) {
  return (
    <Suspense fallback={<TabSkeleton />}>
      <FilteredRoutesTab searchParams={props.searchParams} />
    </Suspense>
  );
}
