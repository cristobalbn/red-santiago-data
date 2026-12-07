import { LockKeyhole } from "lucide-react";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { visibleNavHrefs } from "@/config/navigation";
import { requireUser } from "@/server/auth/session";

async function HomeDestination() {
  const user = await requireUser();
  const [firstView] = visibleNavHrefs(user.permissions);
  if (firstView) redirect(firstView);

  return (
    <EmptyState
      icon={LockKeyhole}
      title="Sin secciones disponibles"
      description="Pide a un administrador que revise los permisos de tu rol."
    />
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={null}>
      <HomeDestination />
    </Suspense>
  );
}
