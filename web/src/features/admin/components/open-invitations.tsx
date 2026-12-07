"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";

import { type AdminActionState, discardInvitationAction, retryInvitationAction } from "../actions";
import type { InvitationRow } from "../server/queries";
import { ActionMessage } from "./form-parts";

function describe({ confirmed, problem, hasLocalAccount }: InvitationRow): string {
  if (confirmed) return "Cognito creó la cuenta; falta el alta local.";
  const reason = problem === "already_exists"
    ? "Desconocido: el correo ya existe en Cognito y no se puede demostrar su origen."
    : problem === "no_confirmation"
      ? "Desconocido: Cognito no confirmó si creó la cuenta."
      : "Desconocido: sin respuesta registrada (puede estar en curso).";
  return hasLocalAccount ? `${reason} Hay una cuenta local con ese correo.` : reason;
}

function InvitationActions({ id, email }: { id: string; email: string }) {
  const [retryState, retry, retrying] = useActionState<AdminActionState, FormData>(retryInvitationAction, { status: "idle" });
  const [discardState, discard, discarding] = useActionState<AdminActionState, FormData>(discardInvitationAction, {
    status: "idle",
  });

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <form action={retry}>
        <input type="hidden" name="invitationId" value={id} />
        <Button type="submit" variant="outline" size="sm" disabled={retrying || discarding} aria-label={`Reintentar invitación de ${email}`}>
          Reintentar
        </Button>
      </form>
      <form action={discard}>
        <input type="hidden" name="invitationId" value={id} />
        <Button type="submit" variant="outline" size="sm" disabled={retrying || discarding} aria-label={`Descartar invitación de ${email}`}>
          Descartar
        </Button>
      </form>
      <ActionMessage state={discardState.status === "idle" ? retryState : discardState} className="basis-full text-right whitespace-normal" />
    </div>
  );
}

export function OpenInvitations({ invitations }: { invitations: InvitationRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Correo</TableHead>
          <TableHead>Estado</TableHead>
          <TableHead>Solicitada</TableHead>
          <TableHead className="text-right">Acciones</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {invitations.map((invitation) => (
          <TableRow key={invitation.id}>
            <TableCell>
              <div className="font-medium">{invitation.email}</div>
              <div className="text-xs text-muted-foreground">Rol autorizado: {invitation.role}</div>
            </TableCell>
            <TableCell className="min-w-56 whitespace-normal">{describe(invitation)}</TableCell>
            <TableCell className="text-muted-foreground">
              <div className="whitespace-nowrap">{formatDateTime(invitation.createdAt)}</div>
              <div className="text-xs">{invitation.invitedBy ?? "—"}</div>
            </TableCell>
            <TableCell>
              <InvitationActions id={invitation.id} email={invitation.email} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
