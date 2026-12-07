"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { navItems } from "@/config/navigation";
import { VIEW_PERMISSIONS } from "@/server/auth/permissions";

import { type AdminActionState, setRoleViewsAction } from "../actions";
import { ActionMessage } from "./form-parts";

const views = Object.values(VIEW_PERMISSIONS).map((code) => ({
  code,
  title: navItems.find((item) => item.permission === code)?.title ?? code,
}));

export function RoleViewsForm({ role, permissions }: { role: string; permissions: string[] }) {
  const [state, action, pending] = useActionState<AdminActionState, FormData>(setRoleViewsAction, { status: "idle" });
  const granted = views.filter(({ code }) => permissions.includes(code));

  return (
    <form action={action} aria-label={`Vistas del rol ${role}`} className="grid content-start gap-3">
      <input type="hidden" name="role" value={role} />
      {/* Remounted when the stored permissions change, so the boxes show them. */}
      <fieldset key={granted.map(({ code }) => code).join()} className="grid gap-2">
        <legend className="mb-2 text-sm font-medium text-foreground">{role}</legend>
        {granted.map(({ code }) => (
          <input key={code} type="hidden" name="expected" value={code} />
        ))}
        {views.map(({ code, title }) => (
          <label key={code} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="views" value={code} defaultChecked={permissions.includes(code)} className="size-4 accent-primary" />
            {title}
          </label>
        ))}
      </fieldset>
      <Button type="submit" variant="outline" size="sm" className="justify-self-start" disabled={pending}>
        {pending ? "Guardando…" : `Guardar ${role}`}
      </Button>
      <ActionMessage state={state} />
    </form>
  );
}
