import type { Metadata } from "next";
import { Suspense } from "react";

import { RoutesTab, TabSkeleton } from "@/features/network/components/analysis/tab-pages";

export const metadata: Metadata = { title: "Recorridos · Análisis de la red" };

export default function Page() {
  return (
    <Suspense fallback={<TabSkeleton />}>
      <RoutesTab />
    </Suspense>
  );
}
