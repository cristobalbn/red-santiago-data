import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { findNavItem } from "@/config/navigation";

/** Temporary page body for sections whose features are not built yet. */
export function SectionPlaceholder({ href }: { href: string }) {
  const item = findNavItem(href);
  return (
    <>
      <PageHeader title={item.title} description={item.description} />
      <EmptyState
        icon={item.icon}
        title="Sección en construcción"
        description="Esta sección se implementará en una fase posterior del proyecto."
      />
    </>
  );
}
