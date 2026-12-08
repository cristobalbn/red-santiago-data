"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { LOAD_LABELS } from "@/features/quarantine/domain";

import { launchLoadAction } from "../load-actions";

export function LoadForm({ disabled, fullBlocked }: { disabled: boolean; fullBlocked: boolean }) {
  const [state, action, pending] = useActionState(launchLoadAction, { status: "idle" });
  const [type, setType] = useState<keyof typeof LOAD_LABELS>("routes");
  const [codes, setCodes] = useState("");
  const [reason, setReason] = useState("");

  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-4"
      onSubmit={(event) => {
        if (!window.confirm(`¿Confirmas la carga «${LOAD_LABELS[type]}»?`)) event.preventDefault();
      }}
    >
      <fieldset disabled={disabled || pending} className="flex flex-col gap-3">
        <label className="flex flex-col gap-2 font-medium">
          Tipo de carga
          <NativeSelect name="type" value={type} onChange={(event) => setType(event.target.value as typeof type)}>
            {Object.entries(LOAD_LABELS).map(([value, label]) => (
              <option key={value} value={value} disabled={value === "full" && fullBlocked}>{label}</option>
            ))}
          </NativeSelect>
        </label>
        {type === "routes" && (
          <label className="flex flex-col gap-2 font-medium">
            Códigos de recorridos
            <Input name="codes" value={codes} onChange={(event) => setCodes(event.target.value)} required maxLength={240} aria-describedby="load-codes-help" />
            <span id="load-codes-help" className="text-sm font-normal text-muted-foreground">Ingresa entre 1 y 20 códigos separados por espacios o comas.</span>
          </label>
        )}
        <label className="flex flex-col gap-2 font-medium">
          Motivo de la carga
          <Textarea name="reason" value={reason} onChange={(event) => setReason(event.target.value)} required minLength={5} maxLength={500} />
        </label>
        <Button className="self-start" type="submit" disabled={disabled || pending || (type === "full" && fullBlocked)}>Solicitar carga</Button>
      </fieldset>
      {pending && <p role="status" className="text-sm">Solicitando carga…</p>}
      {state.status !== "idle" && <p role={state.status === "error" ? "alert" : "status"} className="text-sm">{state.message}</p>}
    </form>
  );
}
