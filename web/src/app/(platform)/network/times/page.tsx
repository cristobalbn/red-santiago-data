import type { Metadata } from "next";
import { Suspense } from "react";

import { TabSkeleton, TimesTab } from "@/features/network/components/analysis/tab-pages";
import { parseNetworkFilters } from "@/features/network/filters";

export const metadata: Metadata = { title: "Tiempos · Análisis de la red" };

async function FilteredTimesTab({ searchParams }: { searchParams: PageProps<"/network/times">["searchParams"] }) {
  return <TimesTab filters={parseNetworkFilters(await searchParams)} />;
}

export default function Page(props: PageProps<"/network/times">) {
  return (
    <Suspense fallback={<TabSkeleton />}>
      <FilteredTimesTab searchParams={props.searchParams} />
    </Suspense>
  );
}
