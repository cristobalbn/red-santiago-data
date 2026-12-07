import type { Metadata } from "next";
import { Suspense } from "react";

import { OperatorsTab, TabSkeleton } from "@/features/network/components/analysis/tab-pages";
import { parseNetworkFilters } from "@/features/network/filters";

export const metadata: Metadata = { title: "Empresas · Análisis de la red" };

async function FilteredOperatorsTab({ searchParams }: { searchParams: PageProps<"/network/operators">["searchParams"] }) {
  return <OperatorsTab filters={parseNetworkFilters(await searchParams)} />;
}

export default function Page(props: PageProps<"/network/operators">) {
  return (
    <Suspense fallback={<TabSkeleton />}>
      <FilteredOperatorsTab searchParams={props.searchParams} />
    </Suspense>
  );
}
