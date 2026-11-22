import type { Metadata } from "next";
import { Suspense } from "react";

import { NetworkOverview, NetworkOverviewSkeleton } from "@/features/network/components/network-overview";

export const metadata: Metadata = { title: "Análisis de la red" };

export default function NetworkPage() {
  return (
    <Suspense fallback={<NetworkOverviewSkeleton />}>
      <NetworkOverview />
    </Suspense>
  );
}
