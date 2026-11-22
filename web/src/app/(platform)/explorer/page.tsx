import type { Metadata } from "next";

import { PageHeader } from "@/components/layout/page-header";
import { SqlExplorer } from "@/features/explorer/components/sql-explorer";

export const metadata: Metadata = { title: "Explorador" };

export default function ExplorerPage() {
  return (
    <>
      <PageHeader
        title="Explorador"
        description="Consultas SQL de solo lectura sobre las tablas Silver y Gold con Amazon Athena."
      />
      <SqlExplorer />
    </>
  );
}
