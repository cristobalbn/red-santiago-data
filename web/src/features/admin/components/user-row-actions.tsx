"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";

import { type AdminActionState, changeRoleAction, setActiveAction } from "../actions";
import { ROLE_NAMES } from "../domain";
import { ActionMessage } from "./form-parts";

type Props = { userId: string; email: string; role: string | null; isActive: boolean; cognitoUnknown: boolean; isSelf: boolean };

export function UserRowActions({ userId, email, role, isActive, cognitoUnknown, isSelf }: Props) {
  const [roleState, roleAction, rolePending] = useActionState<AdminActionState, FormData>(changeRoleAction, {
    status: "idle",
  });
  const [activeState, activeAction, activePending] = useActionState<AdminActionState, FormData>(setActiveAction, {
    status: "idle",
  });

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <form action={roleAction}>
        <input type="hidden" name="userId" value={userId} />
        <label className="sr-only" htmlFor={`role-${userId}`}>
          Rol de {email}
        </label>
        <NativeSelect
          id={`role-${userId}`}
          name="role"
          defaultValue={role ?? "viewer"}
          disabled={rolePending || isSelf}
          title={isSelf ? "No puedes cambiar tu propio rol" : undefined}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
        >
          {ROLE_NAMES.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </NativeSelect>
      </form>
      <form action={activeAction}>
        <input type="hidden" name="userId" value={userId} />
        <input type="hidden" name="active" value={isActive ? "false" : "true"} />
        <Button type="submit" variant="outline" size="sm" disabled={activePending || isSelf}>
          {isActive ? "Desactivar" : "Activar"}
        </Button>
      </form>
      {cognitoUnknown && !isActive ? (
        <form action={activeAction}>
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="active" value="false" />
          <Button type="submit" variant="outline" size="sm" disabled={activePending || isSelf}>
            Reintentar baja en Cognito
          </Button>
        </form>
      ) : null}
      <ActionMessage state={roleState.status === "error" && activeState.status !== "partial" ? roleState : activeState} className="basis-full text-right" />
    </div>
  );
}
