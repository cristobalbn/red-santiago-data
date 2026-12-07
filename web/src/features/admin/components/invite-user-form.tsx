"use client";

import { UserPlus } from "lucide-react";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";

import { type AdminActionState, inviteUserAction } from "../actions";
import { ActionMessage } from "./form-parts";
import { type Area, RoleOptions } from "./role-options";

export function InviteUserForm({ areas }: { areas: Area[] }) {
  const [state, action, pending] = useActionState<AdminActionState, FormData>(inviteUserAction, { status: "idle" });

  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <div className="grid min-w-64 flex-1 gap-1.5">
        <label htmlFor="invite-email" className="text-sm font-medium text-foreground">
          Correo
        </label>
        <Input id="invite-email" name="email" type="email" required autoComplete="off" placeholder="persona@ejemplo.cl" />
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="invite-role" className="text-sm font-medium">
          Rol
        </label>
        <NativeSelect id="invite-role" name="role" defaultValue="viewer" className="min-w-32">
          <RoleOptions areas={areas} />
        </NativeSelect>
      </div>
      <Button type="submit" size="lg" disabled={pending}>
        <UserPlus aria-hidden />
        {pending ? "Invitando…" : "Invitar"}
      </Button>
      <ActionMessage state={state} className="basis-full" />
    </form>
  );
}
