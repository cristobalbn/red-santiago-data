import { connection } from "next/server";

import { hasPermission, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { getCurrentUser } from "@/server/auth/session";
import { readNetworkLines } from "@/server/serving";

const headers = { "Cache-Control": "private, no-store" };

/** Simplified shapes of every route, loaded by the network map on demand. */
export async function GET() {
  await connection(); // per-request: it depends on the session cookie
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  if (!hasPermission(user.permissions, VIEW_PERMISSIONS.network)) {
    return Response.json({ error: "forbidden" }, { status: 403, headers });
  }
  return Response.json(await readNetworkLines(), { headers });
}
