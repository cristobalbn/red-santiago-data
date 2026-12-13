import { connection } from "next/server";

import { hasPermission, VIEW_PERMISSIONS } from "@/server/auth/permissions";
import { getCurrentUser } from "@/server/auth/session";
import { readNetworkLines, readNetworkRoutes } from "@/server/serving";

const headers = { "Cache-Control": "private, no-store" };

/** Simplified shapes of every listed route, loaded by the network map on demand. */
export async function GET() {
  await connection(); // per-request: it depends on the session cookie
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  if (!hasPermission(user.permissions, VIEW_PERMISSIONS.network)) {
    return Response.json({ error: "not_found" }, { status: 404, headers });
  }
  const [lines, routes] = await Promise.all([readNetworkLines(), readNetworkRoutes()]);
  const retired = new Set(routes.filter((route) => route.listed === false).map((route) => route.code));
  return Response.json(lines.filter((line) => !retired.has(line.code)), { headers });
}
