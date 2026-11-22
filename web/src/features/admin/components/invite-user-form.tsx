"use client";

import { UserPlus } from "lucide-react";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { type AdminActionState, inviteUserAction } from "../actions";
import { ROLE_NAMES } from "../domain";
import { ActionMessage, NativeSelect } from "./form-parts";

export function InviteUserForm() {
  const [state, action, pending] = useActionState<AdminActionState, FormData>(inviteUserAction, { status: "idle" });

  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <div className="grid min-w-64 flex-1 gap-1.5">
        <label htmlFor="invite-email" className="text-sm font-medium">
          Correo
        </label>
        <Input id="invite-email" name="email" type="email" required autoComplete="off" placeholder="persona@ejemplo.cl" />
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="invite-role" className="text-sm font-medium">
          Rol
        </label>
        <NativeSelect id="invite-role" name="role" defaultValue="viewer">
          {ROLE_NAMES.map((role) => (
            <option key={role} value={role}>
              {role}
            </option>
          ))}
        </NativeSelect>
      </div>
      <Button type="submit" disabled={pending}>
        <UserPlus aria-hidden />
        {pending ? "Invitando…" : "Invitar"}
      </Button>
      <ActionMessage state={state} className="basis-full" />
    </form>
  );
}
