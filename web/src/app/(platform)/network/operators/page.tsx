import type { Metadata } from "next";
import { Suspense } from "react";

import { OperatorsTab, TabSkeleton } from "@/features/network/components/analysis/tab-pages";

export const metadata: Metadata = { title: "Empresas · Análisis de la red" };

export default function Page() {
  return (
    <Suspense fallback={<TabSkeleton />}>
      <OperatorsTab />
    </Suspense>
  );
}
