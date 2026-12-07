import type { Metadata } from "next";
import { Suspense } from "react";

import {
  OverviewActivity,
  OverviewDashboard,
  OverviewDashboardSkeleton,
  OverviewIntro,
} from "@/features/overview/components/overview-dashboard";

export const metadata: Metadata = { title: "Actividad de ingesta" };

export default function OverviewPage() {
  return (
    <>
      <OverviewIntro activity={
        <Suspense fallback={<div className="h-42" />}>
          <OverviewActivity />
        </Suspense>
      } />
      <Suspense fallback={<OverviewDashboardSkeleton />}>
        <OverviewDashboard />
      </Suspense>
    </>
  );
}
