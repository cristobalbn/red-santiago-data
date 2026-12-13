import type { Metadata } from "next";
import { Suspense } from "react";

import { StopsTab, TabSkeleton } from "@/features/network/components/analysis/tab-pages";
import { parseNetworkFilters, parseStopSearch } from "@/features/network/filters";

export const metadata: Metadata = { title: "Paraderos · Análisis de la red" };

async function FilteredStopsTab({ searchParams }: { searchParams: PageProps<"/network/stops">["searchParams"] }) {
  const params = await searchParams;
  return <StopsTab filters={parseNetworkFilters(params)} search={parseStopSearch(params)} />;
}

export default function Page(props: PageProps<"/network/stops">) {
  return (
    <Suspense fallback={<TabSkeleton />}>
      <FilteredStopsTab searchParams={props.searchParams} />
    </Suspense>
  );
}
