import type { Metadata } from "next";
import { Suspense } from "react";

import { Panel } from "@/components/dashboard/panel";
import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { TotpEnrollment } from "@/features/mfa/components/totp-enrollment";
import { enrollmentToken } from "@/server/auth/mfa";
import { PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";

export const metadata: Metadata = { title: "Segundo factor" };

async function SecurityGate() {
  const user = await requireView(PERMISSIONS.manageUsers);
  // Only whether it can continue reaches the browser, never the token.
  const verified = await enrollmentToken(user) !== null;
  return (
    <Panel
      id="totp"
      title="Aplicación de autenticación (TOTP)"
      description="Opcional y solo para tu propia cuenta de administrador. No se usa SMS."
    >
      <TotpEnrollment verified={verified} />
    </Panel>
  );
}

export default function SecurityPage() {
  return (
    <>
      <PageHeader title="Segundo factor" description="Un código de tu teléfono además de la contraseña." />
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-2xl" />}>
        <SecurityGate />
      </Suspense>
    </>
  );
}
