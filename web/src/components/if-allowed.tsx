import { type ReactNode, Suspense } from "react";

import type { Permission } from "@/server/auth/permissions";
import { can } from "@/server/auth/session";

async function Granted({ permission, children }: { permission: Permission; children: ReactNode }) {
  return (await can(permission)) ? children : null;
}

/** Server content for who holds the permission; nothing, not even a placeholder, for the rest. */
export function IfAllowed(props: { permission: Permission; children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Granted {...props} />
    </Suspense>
  );
}
