import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { DatasetList } from "@/features/catalog/components/dataset-list";

export const metadata: Metadata = { title: "Catálogo" };

export default function CatalogPage() {
  return (
    <>
      <PageHeader
        title="Catálogo"
        description="Datasets del data lake registrados en el AWS Glue Data Catalog."
      />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <DatasetList />
      </Suspense>
    </>
  );
}
