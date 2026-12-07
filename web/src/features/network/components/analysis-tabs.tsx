"use client";

import { Building2, Clock, LayoutGrid, MapPin, Route, Scale } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";

import { NETWORK_PAGES } from "@/config/navigation";
import { cn } from "@/lib/utils";

import { type NetworkFilters, parseNetworkFilters, withNetworkFilters } from "../filters";

const TAB_STYLE = {
  "/network": { icon: LayoutGrid, simulated: false },
  "/network/compare": { icon: Scale, simulated: false },
  "/network/stops": { icon: MapPin, simulated: true },
  "/network/routes": { icon: Route, simulated: true },
  "/network/operators": { icon: Building2, simulated: true },
  "/network/times": { icon: Clock, simulated: true },
} as const;

export const ANALYSIS_TABS = NETWORK_PAGES.map((page) => ({ ...page, ...TAB_STYLE[page.href] }));

const EMPTY_FILTERS: NetworkFilters = { operator: null, comuna: null };

/** Underlined section tabs; the red indicator slides to the active tab and preserves URL filters. */
export function AnalysisTabs({ pathname, filters = EMPTY_FILTERS, allowed }: {
  pathname: string | null;
  filters?: NetworkFilters;
  /** Hrefs the user may open; every tab when omitted. */
  allowed?: readonly string[];
}) {
  const tabs = allowed ? ANALYSIS_TABS.filter((tab) => allowed.includes(tab.href)) : ANALYSIS_TABS;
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
        {tabs.map(({ href, label, icon: Icon, simulated }) => (
          <Link
            key={href}
            href={withNetworkFilters(href, filters)}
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

export function ActiveAnalysisTabs({ allowed }: { allowed: readonly string[] }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  return <AnalysisTabs pathname={pathname} filters={parseNetworkFilters(searchParams)} allowed={allowed} />;
}
