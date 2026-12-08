"use client";

import { Download, Search } from "lucide-react";
import { useDeferredValue, useState } from "react";

import { Pagination } from "@/components/dashboard/pagination";
import { Panel } from "@/components/dashboard/panel";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { buildExportUrl, type NetworkFilters } from "../../filters";
import type { listStopsForAnalysis } from "../../server/queries";

const PAGE_SIZE = 12;

export function StopsAnalysis({
  stops,
  filters = { operator: null, comuna: null },
}: {
  stops: Awaited<ReturnType<typeof listStopsForAnalysis>>;
  filters?: NetworkFilters;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const deferred = useDeferredValue(query);

  const q = deferred.trim().toLowerCase();
  const filtered = stops.filter((s) => `${s.name ?? ""} ${s.code}`.toLowerCase().includes(q));
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const rows = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  return (
    <Panel
      id="stops-table"
      flush
      title="Detalle por paradero"
      actions={
        <a href={buildExportUrl("stops", filters, { q: deferred.trim() || null })} download className={buttonVariants({ variant: "outline", size: "sm" })}>
          <Download aria-hidden /> CSV
        </a>
      }
    >
      <div className="border-b px-5 py-4">
        <label className="relative block">
          <span className="sr-only">Buscar paradero</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} placeholder="Nombre o código" className="pl-9" />
        </label>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Paradero</TableHead>
            <TableHead>Comuna</TableHead>
            <TableHead className="text-right">Recorridos</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((s) => (
            <TableRow key={s.code}>
              <TableCell className="max-w-72 whitespace-normal">
                <div className="font-medium">{s.name ?? s.code}</div>
                <div className="font-mono text-xs text-muted-foreground">{s.code}</div>
              </TableCell>
              <TableCell className="text-muted-foreground">{s.comuna ?? "—"}</TableCell>
              <TableCell className="text-right font-medium tabular-nums">{s.routes}</TableCell>
            </TableRow>
          ))}
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={3} className="py-10 text-center text-muted-foreground">
                Ningún paradero coincide con los filtros.
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
      <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} className="border-t" />
    </Panel>
  );
}
