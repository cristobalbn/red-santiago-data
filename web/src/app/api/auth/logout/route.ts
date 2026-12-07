import { NextResponse } from "next/server";

import { logoutUrl } from "@/server/auth/oidc";
import { destroySession } from "@/server/auth/session";

/** POST only (sent from a form), so a link or image cannot log users out. */
export async function POST() {
  try {
    await destroySession();
  } catch (error) {
    console.error("Could not revoke the session", error);
    return new NextResponse("No se pudo cerrar la sesión. Vuelve a intentarlo.", { status: 503 });
  }
  return NextResponse.redirect(logoutUrl(), { status: 303 });
}
