import type { StopDetail } from "../server/queries";

/**
 * Builds the DOM content of a map popup for one stop. Text is set with
 * textContent (never innerHTML), so names coming from the source are inert.
 */
export async function stopPopup(code: string, { currentRoute, linkRoutes }: { currentRoute?: string; linkRoutes: boolean }): Promise<HTMLElement> {
  const root = document.createElement("div");
  root.className = "grid gap-2 text-sm";

  const add = (tag: string, className: string, text: string, parent: HTMLElement = root) => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
  };

  let stop: StopDetail | null = null;
  try {
    const response = await fetch(`/api/network/stops/${encodeURIComponent(code)}`, { cache: "no-store" });
    if (response.ok) stop = (await response.json()) as StopDetail;
  } catch {
    stop = null;
  }

  if (!stop) {
    add("p", "font-medium", code);
    add("p", "text-xs opacity-70", "No se pudo cargar el detalle del paradero.").setAttribute("role", "alert");
    const retry = add("button", "min-h-6 w-fit rounded-md border border-white/20 px-2 text-xs font-medium hover:bg-white hover:text-black", "Reintentar") as HTMLButtonElement;
    retry.type = "button";
    retry.addEventListener("click", async () => {
      retry.disabled = true;
      const next = await stopPopup(code, { currentRoute, linkRoutes });
      root.replaceChildren(...next.children);
      root.querySelector<HTMLElement>("a, button")?.focus();
    });
    return root;
  }

  const header = document.createElement("div");
  root.append(header);
  add("p", "font-semibold leading-snug", stop.name ?? stop.code, header);
  add("p", "text-xs opacity-70", [stop.code, stop.comuna, stop.axis].filter(Boolean).join(" · "), header);

  const routes = [...new Map(stop.routes.map((r) => [r.code, r])).values()];
  add("p", "text-xs opacity-70", routes.length === 1 ? "1 recorrido pasa por aquí" : `${routes.length} recorridos pasan por aquí`);

  const page = document.createElement("a");
  page.href = `/stops/${encodeURIComponent(stop.code)}`;
  page.textContent = "Ver paradero →";
  page.setAttribute("aria-label", `Ver paradero ${stop.name ?? stop.code}`);
  page.className = "inline-flex min-h-6 w-fit items-center text-xs font-medium underline underline-offset-2 hover:opacity-80";
  root.append(page);

  const list = document.createElement("div");
  list.className = "flex max-h-36 flex-wrap gap-1 overflow-auto";
  root.append(list);
  for (const route of routes) {
    const link = document.createElement(linkRoutes ? "a" : "span");
    if (link instanceof HTMLAnchorElement) link.href = `/routes/${encodeURIComponent(route.code)}`;
    link.textContent = route.code;
    link.setAttribute("aria-label", `Recorrido ${route.code}`);
    link.title = stop.routes
      .filter((r) => r.code === route.code)
      .map((r) => `${r.direction === "ida" ? "Ida" : "Regreso"} → ${r.destination ?? "—"}`)
      .join("\n");
    link.className =
      "inline-flex min-h-6 min-w-6 items-center rounded-md border px-1.5 font-mono text-xs font-semibold hover:bg-white hover:text-black" +
      (route.code === currentRoute ? " border-white bg-white text-black" : " border-white/20");
    link.style.borderLeft = `3px solid ${route.color ?? "#8a8a8a"}`;
    list.append(link);
  }
  return root;
}
