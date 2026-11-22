import { LogOut } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getCurrentUser } from "@/server/auth/session";

export async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) return null;

  return (
    <div className="flex items-center gap-2 px-1 group-data-[collapsible=icon]:hidden">
      <div className="grid min-w-0 flex-1 leading-tight">
        <span className="truncate text-sm font-medium">{user.displayName ?? user.email}</span>
        <span className="truncate text-xs text-muted-foreground">
          {user.roles.length ? user.roles.join(", ") : "sin rol asignado"}
        </span>
      </div>
      <form action="/api/auth/logout" method="post">
        <Button type="submit" variant="ghost" size="icon" aria-label="Cerrar sesión" title="Cerrar sesión">
          <LogOut aria-hidden />
        </Button>
      </form>
    </div>
  );
}
