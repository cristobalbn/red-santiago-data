import { NextResponse } from "next/server";

import { logoutUrl } from "@/server/auth/oidc";
import { destroySession } from "@/server/auth/session";

/** POST only (sent from a form), so a link or image cannot log users out. */
export async function POST() {
  await destroySession();
  return NextResponse.redirect(logoutUrl(), { status: 303 });
}
