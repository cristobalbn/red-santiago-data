import { LogOut } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getCurrentUser } from "@/server/auth/session";

function initials(name: string) {
  const parts = name.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) return null;
  const name = user.displayName ?? user.email;

  return (
    <div className="flex items-center gap-2.5 rounded-xl p-1 group-data-[collapsible=icon]:hidden">
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-[0.6875rem] font-semibold text-sidebar-primary-foreground ring-2 ring-sidebar ring-offset-1 ring-offset-sidebar-border"
      >
        {initials(name)}
      </span>
      <div className="grid min-w-0 flex-1 leading-tight">
        <span className="truncate text-sm font-medium">{name}</span>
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
