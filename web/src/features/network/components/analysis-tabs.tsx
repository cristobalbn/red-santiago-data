"use client";

import { Building2, Clock, LayoutGrid, MapPin, Route } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

export const ANALYSIS_TABS = [
  { href: "/network", label: "Resumen", icon: LayoutGrid, simulated: false },
  { href: "/network/stops", label: "Paraderos", icon: MapPin, simulated: true },
  { href: "/network/routes", label: "Recorridos", icon: Route, simulated: true },
  { href: "/network/operators", label: "Empresas", icon: Building2, simulated: true },
  { href: "/network/times", label: "Tiempos", icon: Clock, simulated: true },
] as const;

/** Underlined section tabs; the red indicator slides to the active tab. */
export function AnalysisTabs({ pathname }: { pathname: string | null }) {
  const nav = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);
  const active = ANALYSIS_TABS.find((tab) => tab.href === pathname)?.href ?? null;

  useLayoutEffect(() => {
    const element = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const measure = () =>
      setIndicator(element ? { left: element.offsetLeft, width: element.offsetWidth } : null);
    measure();
    element?.scrollIntoView({ block: "nearest", inline: "nearest" });
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [active]);

  return (
    <nav aria-label="Secciones del análisis" className="-mb-px overflow-x-auto [scrollbar-width:none]">
      <div ref={nav} className="relative flex w-max gap-1">
        {ANALYSIS_TABS.map(({ href, label, icon: Icon, simulated }) => (
          <Link
            key={href}
            href={href}
            aria-current={active === href ? "page" : undefined}
            className={cn(
              "group/tab flex items-center gap-2 rounded-t-lg px-3 pt-2 pb-3 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:bg-muted motion-safe:transition-colors",
              "aria-[current=page]:text-foreground",
            )}
          >
            <Icon className="size-4 group-aria-[current=page]/tab:text-identity-accent" aria-hidden />
            {label}
            {simulated ? (
              <span className="size-1.5 rounded-full bg-caution/70" title="Usa datos simulados" aria-label="(datos simulados)" />
            ) : null}
          </Link>
        ))}
        <span
          aria-hidden
          className="absolute bottom-0 h-0.5 rounded-full bg-identity-accent motion-safe:transition-[left,width] motion-safe:duration-300 motion-safe:ease-(--ease-out-soft)"
          style={indicator ? { left: indicator.left, width: indicator.width } : { width: 0 }}
        />
      </div>
    </nav>
  );
}

export function ActiveAnalysisTabs() {
  return <AnalysisTabs pathname={usePathname()} />;
}
