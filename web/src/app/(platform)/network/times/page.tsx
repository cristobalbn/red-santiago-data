import type { Metadata } from "next";
import { Suspense } from "react";

import { TimesTab, TabSkeleton } from "@/features/network/components/analysis/tab-pages";

export const metadata: Metadata = { title: "Tiempos · Análisis de la red" };

export default function Page() {
  return (
    <Suspense fallback={<TabSkeleton />}>
      <TimesTab />
    </Suspense>
  );
}
