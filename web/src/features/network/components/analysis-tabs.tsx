"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { type NetworkFilters, parseNetworkFilters, withNetworkFilters } from "../filters";

/** Sent by the server with the granted tabs only. */
export type AnalysisTab = { href: string; label: string; icon: ReactNode; simulated: boolean };

const EMPTY_FILTERS: NetworkFilters = { operator: null, comuna: null };

/** Underlined section tabs; the red indicator slides to the active tab and preserves URL filters. */
export function AnalysisTabs({ pathname, filters = EMPTY_FILTERS, tabs }: {
  pathname: string | null;
  filters?: NetworkFilters;
  tabs: readonly AnalysisTab[];
}) {
  const nav = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);
  const active = tabs.find((tab) => tab.href === pathname)?.href ?? null;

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
        {tabs.map(({ href, label, icon, simulated }) => (
          <Link
            key={href}
            href={withNetworkFilters(href, filters)}
            prefetch={false}
            aria-current={active === href ? "page" : undefined}
            className={cn(
              "group/tab flex items-center gap-2 rounded-t-lg px-3 pt-2 pb-3 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors",
              "aria-[current=page]:text-foreground",
            )}
          >
            {icon}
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

export function ActiveAnalysisTabs({ tabs }: { tabs: readonly AnalysisTab[] }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  return <AnalysisTabs pathname={pathname} filters={parseNetworkFilters(searchParams)} tabs={tabs} />;
}
