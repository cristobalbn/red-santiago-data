import { askAssistant } from "@/features/assistant/server/ask";
import { hasPermission, PERMISSIONS } from "@/server/auth/permissions";
import { getCurrentUser } from "@/server/auth/session";

const headers = { "Cache-Control": "private, no-store" };
const refuse = (status: number, message: string) => Response.json({ status: "error", message }, { status, headers });

/** A question from the assistant bubble, which is on every page (decision 037). */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return refuse(401, "Tu sesión terminó. Vuelve a entrar.");
  if (!hasPermission(user.permissions, PERMISSIONS.assistant)) return refuse(404, "No tienes permiso para usar el asistente.");
  // Another site can make the browser post here: it can neither set this origin nor send JSON without asking first.
  const origin = request.headers.get("origin");
  const json = request.headers.get("content-type")?.startsWith("application/json");
  if (!json || origin !== new URL(process.env.APP_URL ?? request.url).origin) return refuse(403, "Solicitud no admitida.");
  const sent: unknown = await request.json().catch(() => null);
  return Response.json(await askAssistant(user, sent), { headers });
}
