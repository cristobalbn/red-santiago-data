"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

type PaginationProps = {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  className?: string;
};

/** Pages are 0-based. Shows first, last and the pages around the current one. */
export function Pagination({ page, pageSize, total, onPageChange, className }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  const visible = [...new Set([0, page - 1, page, page + 1, pages - 1])].filter((p) => p >= 0 && p < pages).sort((a, b) => a - b);

  return (
    <nav aria-label="Paginación" className={cn("flex flex-wrap items-center justify-between gap-3 px-5 py-3", className)}>
      <p className="text-xs text-muted-foreground tabular-nums">
        {formatNumber(from)}–{formatNumber(to)} de {formatNumber(total)}
      </p>
      <div className="flex items-center gap-1">
        <Button type="button" variant="ghost" size="icon-sm" disabled={page === 0} onClick={() => onPageChange(page - 1)} aria-label="Página anterior">
          <ChevronLeft aria-hidden />
        </Button>
        {visible.map((p, i) => (
          <span key={p} className="flex items-center gap-1">
            {i > 0 && p - visible[i - 1] > 1 ? <span className="px-1 text-xs text-muted-foreground">…</span> : null}
            <button
              type="button"
              aria-current={p === page ? "page" : undefined}
              onClick={() => onPageChange(p)}
              className="min-w-7 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground tabular-nums hover:bg-muted hover:text-foreground aria-[current=page]:bg-foreground aria-[current=page]:text-background motion-safe:transition-colors"
            >
              {p + 1}
            </button>
          </span>
        ))}
        <Button type="button" variant="ghost" size="icon-sm" disabled={page >= pages - 1} onClick={() => onPageChange(page + 1)} aria-label="Página siguiente">
          <ChevronRight aria-hidden />
        </Button>
      </div>
    </nav>
  );
}
