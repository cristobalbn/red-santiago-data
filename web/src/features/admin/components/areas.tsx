"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PAGE_OPTIONS } from "@/config/navigation";
import { PERMISSIONS } from "@/server/auth/permissions";

import { type AdminActionState, createAreaAction, deleteAreaAction, updateAreaAction } from "../actions";
import type { AreaRow } from "../server/queries";
import { ActionMessage } from "./form-parts";

/** A new area starts with every box empty, the SQL Explorer included. */
function PageBoxes({ granted }: { granted: readonly string[] }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium text-foreground">Páginas</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {PAGE_OPTIONS.map(({ code, title }) => (
          <div key={code} className={code === PERMISSIONS.query ? "sm:col-span-2" : undefined}>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="pages" value={code} defaultChecked={granted.includes(code)} className="size-4 accent-primary" />
              {title}
            </label>
            {code === PERMISSIONS.query ? (
              <p className="mt-1 text-xs text-destructive">
                Advertencia: el Explorador permite consultar todos los datos, sin importar las páginas marcadas.
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </fieldset>
  );
}

function NameField({ id, defaultValue }: { id: string; defaultValue?: string }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        Nombre del área
      </label>
      <Input id={id} name="name" required minLength={2} maxLength={40} autoComplete="off" defaultValue={defaultValue} placeholder="Operaciones" />
    </div>
  );
}

function CreateAreaForm() {
  const [state, action, pending] = useActionState<AdminActionState, FormData>(createAreaAction, { status: "idle" });

  return (
    <form action={action} aria-label="Crear área" className="grid content-start gap-3 rounded-xl border border-dashed p-4">
      <NameField id="new-area-name" />
      <PageBoxes granted={[]} />
      <Button type="submit" size="sm" className="justify-self-start" disabled={pending}>
        {pending ? "Creando…" : "Crear área"}
      </Button>
      <ActionMessage state={state} />
    </form>
  );
}

function AreaForm({ area }: { area: AreaRow }) {
  const [updateState, update, updating] = useActionState<AdminActionState, FormData>(updateAreaAction, { status: "idle" });
  const [deleteState, remove, deleting] = useActionState<AdminActionState, FormData>(deleteAreaAction, { status: "idle" });
  const inUse = area.users > 0 || area.openInvitations > 0;
  const stored = area.permissions.toSorted();

  return (
    <div className="grid content-start gap-3 rounded-xl border p-4">
      <form action={update} aria-label={`Área ${area.name}`} className="grid gap-3">
        <input type="hidden" name="areaId" value={area.id} />
        {/* Remounted when the stored area changes, so the fields show it. */}
        <div key={`${area.name}|${stored.join()}`} className="grid gap-3">
          <input type="hidden" name="expectedName" value={area.name} />
          {stored.map((code) => (
            <input key={code} type="hidden" name="expected" value={code} />
          ))}
          <NameField id={`area-${area.id}`} defaultValue={area.name} />
          <PageBoxes granted={stored} />
        </div>
        <Button type="submit" variant="outline" size="sm" className="justify-self-start" disabled={updating || deleting}>
          {updating ? "Guardando…" : "Guardar área"}
        </Button>
        <ActionMessage state={updateState} />
      </form>
      <form action={remove} className="grid gap-2 border-t pt-3">
        <input type="hidden" name="areaId" value={area.id} />
        <p className="text-xs text-muted-foreground">
          Usuarios: {area.users} · Invitaciones abiertas: {area.openInvitations}
          {inUse ? ". Para eliminarla, primero debe quedar sin ambos." : ""}
        </p>
        <Button
          type="submit"
          variant="outline"
          size="sm"
          className="justify-self-start"
          disabled={inUse || updating || deleting}
          aria-label={`Eliminar área ${area.name}`}
        >
          Eliminar
        </Button>
        <ActionMessage state={deleteState} />
      </form>
    </div>
  );
}

export function Areas({ areas }: { areas: AreaRow[] }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <CreateAreaForm />
      {areas.map((area) => (
        <AreaForm key={area.id} area={area} />
      ))}
    </div>
  );
}
