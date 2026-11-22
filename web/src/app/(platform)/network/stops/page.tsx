import type { Metadata } from "next";
import { Suspense } from "react";

import { StopsTab, TabSkeleton } from "@/features/network/components/analysis/tab-pages";

export const metadata: Metadata = { title: "Paraderos · Análisis de la red" };

export default function Page() {
  return (
    <Suspense fallback={<TabSkeleton />}>
      <StopsTab />
    </Suspense>
  );
}
