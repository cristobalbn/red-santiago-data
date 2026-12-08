"use server";

import { redirect } from "next/navigation";
import { renderSVG } from "uqr";
import { z } from "zod";

import { tryAudit } from "@/server/audit";
import { endEnrollment, enrollmentToken, startMfaSignIn, stillAdministers } from "@/server/auth/mfa";
import { PERMISSIONS } from "@/server/auth/permissions";
import { ForbiddenError, requirePermission } from "@/server/auth/session";
import type { CurrentUser } from "@/server/auth/users";
import { associateTotp, preferTotp, verifyTotp } from "@/server/integrations/cognito";

export type MfaState =
  | { status: "idle" }
  /** The secret travels once to the page that asked for it and is kept nowhere. */
  | { status: "key"; secret: string; qr: string }
  | { status: "ok" | "partial" | "error"; message: string };

const codeSchema = z.string().regex(/^\d{6}$/);

const EXPIRED: MfaState = { status: "error", message: "La verificación de identidad venció. Vuelve a empezar." };

function denied(error: unknown): MfaState {
  if (!(error instanceof ForbiddenError)) throw error;
  return { status: "error", message: "No tienes permiso para configurar el segundo factor." };
}

const entry = (user: CurrentUser, action: string, metadata?: object) =>
  ({ userId: user.id, action, entity: "user", entityId: user.id, metadata });

/** Only the error name is logged and stored: nothing from the request, which carries the token. */
async function failed(user: CurrentUser, error: unknown, result: "error" | "partial", message: string): Promise<MfaState> {
  const name = (error as { name?: string }).name ?? "Error";
  console.error("TOTP enrollment failed", { name });
  await tryAudit(entry(user, "auth.mfa_totp_failed", { result, reason: message, error: name }));
  return { status: result, message };
}

export async function startMfaSignInAction(): Promise<MfaState> {
  let url: string;
  try {
    url = await startMfaSignIn(await requirePermission(PERMISSIONS.manageUsers));
  } catch (error) {
    return denied(error);
  }
  redirect(url);
}

export async function generateTotpKeyAction(): Promise<MfaState> {
  let user: CurrentUser;
  try {
    user = await requirePermission(PERMISSIONS.manageUsers);
  } catch (error) {
    return denied(error);
  }
  const token = await enrollmentToken(user);
  if (!token) return EXPIRED;
  if (!await tryAudit(entry(user, "auth.mfa_totp_requested"))) {
    return { status: "error", message: "No se pudo registrar la solicitud; no se envió a Cognito." };
  }
  try {
    const secret = await associateTotp(token);
    const issuer = encodeURIComponent("Red Santiago Data");
    const uri = `otpauth://totp/${issuer}:${encodeURIComponent(user.email)}?secret=${secret}&issuer=${issuer}`;
    const qr = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderSVG(uri, { border: 4 }))}`;
    return { status: "key", secret, qr };
  } catch (error) {
    return failed(user, error, "error", "Cognito no entregó la clave. Verifica tu identidad otra vez.");
  }
}

export async function confirmTotpAction(_prev: MfaState, formData: FormData): Promise<MfaState> {
  let user: CurrentUser;
  try {
    user = await requirePermission(PERMISSIONS.manageUsers);
  } catch (error) {
    return denied(error);
  }
  const token = await enrollmentToken(user);
  if (!token) return EXPIRED;
  const code = codeSchema.safeParse(formData.get("code"));
  if (!code.success) return { status: "error", message: "El código tiene 6 dígitos." };

  try {
    if (!await verifyTotp(token, code.data)) {
      return failed(user, { name: "CodeMismatch" }, "error", "El código no coincide. Revisa la hora del teléfono e inténtalo de nuevo.");
    }
  } catch (error) {
    return failed(user, error, "error", "Cognito no confirmó el código. Vuelve a intentarlo.");
  }
  if (!await stillAdministers(user)) {
    await endEnrollment();
    return failed(user, { name: "Revoked" }, "partial", "Tu permiso o tu sesión cambió: el código se verificó, pero no se activó el segundo factor.");
  }
  try {
    await preferTotp(token);
  } catch (error) {
    return failed(user, error, "partial", "El código se verificó, pero Cognito no confirmó que lo pedirá al iniciar sesión. Reinténtalo.");
  }
  const audited = await tryAudit(entry(user, "auth.mfa_totp_enabled"));
  await endEnrollment();
  return audited
    ? { status: "ok", message: "Segundo factor activado: Cognito pedirá el código en tu próximo inicio de sesión." }
    : { status: "partial", message: "Segundo factor activado en Cognito, pero no quedó en la auditoría." };
}
