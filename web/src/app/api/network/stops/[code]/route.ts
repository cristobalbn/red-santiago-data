import { getStopDetail } from "@/features/network/server/queries";
import { getCurrentUser } from "@/server/auth/session";

/** Stop details for the map popups: name, comuna and every route that serves it. */
export async function GET(_request: Request, { params }: RouteContext<"/api/network/stops/[code]">) {
  if (!(await getCurrentUser())) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { code } = await params;
  const stop = await getStopDetail(code);
  if (!stop) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(stop, { headers: { "Cache-Control": "private, max-age=300" } });
}
