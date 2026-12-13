"use client";

import { useActionState, useEffect, useId, useRef } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { confirmTotpAction, generateTotpKeyAction, type MfaState, startMfaSignInAction } from "../actions";

const idle: MfaState = { status: "idle" };

function Message({ state, id }: { state: MfaState; id?: string }) {
  if (state.status === "idle" || state.status === "key") return null;
  return (
    <p id={id} role={state.status === "ok" ? "status" : "alert"} className={state.status === "ok" ? "text-sm" : "text-sm text-destructive"}>
      {state.message}
    </p>
  );
}

/** `verified`: the administrator has just signed in again and may enroll. */
export function TotpEnrollment({ verified }: { verified: boolean }) {
  const [signIn, startSignIn, signingIn] = useActionState(startMfaSignInAction, idle);
  const [key, generate, generating] = useActionState(generateTotpKeyAction, idle);
  const [confirmation, confirm, confirming] = useActionState(confirmTotpAction, idle);
  const code = useRef<HTMLInputElement>(null);
  const messageId = useId();
  const failed = confirmation.status === "error" || confirmation.status === "partial";

  // The pressed button is disabled while the request runs, which drops the keyboard focus.
  useEffect(() => {
    if (confirmation.status === "error" || confirmation.status === "partial") code.current?.focus();
  }, [confirmation]);

  // Stays on screen after success, when the enrollment is already closed.
  if (confirmation.status === "ok" || (confirmation.status === "partial" && !verified)) return <Message state={confirmation} />;

  if (!verified) {
    return (
      <form action={startSignIn} className="flex flex-col items-start gap-3">
        <p className="max-w-[62ch] text-sm text-muted-foreground">
          Para configurarlo, Cognito te pedirá la contraseña otra vez. Después tendrás 5 minutos para registrar tu aplicación de
          autenticación. Si ya tenías una, la nueva la reemplaza cuando confirmes su código.
        </p>
        <Button type="submit" disabled={signingIn}>Verificar identidad y configurar</Button>
        <Message state={signIn} />
      </form>
    );
  }

  return (
    <div className="flex flex-col items-start gap-5">
      {key.status === "key" ? (
        <>
          <p className="text-sm">1. Escanea el código con tu aplicación de autenticación o escribe la clave.</p>
          {/* A data URL built on the server: next/image has nothing to optimize. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={key.qr} alt="Código QR para tu aplicación de autenticación" className="size-48 rounded-lg bg-white" />
          <code className="max-w-full rounded-md bg-muted px-3 py-2 text-xs break-all">{key.secret}</code>
          <p className="text-xs text-muted-foreground">La clave no se guarda: si sales de esta página, genera otra.</p>
          <form action={confirm} className="flex flex-col items-start gap-3">
            <label htmlFor="totp-code" className="text-sm">2. Escribe el código de 6 dígitos que muestra la aplicación.</label>
            <Input
              id="totp-code"
              ref={code}
              aria-describedby={failed ? messageId : undefined}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              required
              className="w-40"
            />
            <Button type="submit" disabled={confirming}>Activar segundo factor</Button>
          </form>
          <Message state={confirmation} id={messageId} />
        </>
      ) : (
        <form action={generate} className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">Identidad verificada.</p>
          <Button type="submit" disabled={generating}>Generar clave</Button>
          <Message state={key} />
        </form>
      )}
    </div>
  );
}
