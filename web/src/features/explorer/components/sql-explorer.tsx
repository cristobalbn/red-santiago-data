"use client";

import { CircleAlert, Download, Play, Sparkles } from "lucide-react";
import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { downloadCsv } from "@/lib/csv-export";

import { type ExplorerState, runQueryAction } from "../actions";
import { EXAMPLE_QUERIES } from "../examples";
import { MAX_ROWS } from "../sql";

const bytes = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
const usd = new Intl.NumberFormat("es-CL", { style: "currency", currency: "USD", maximumFractionDigits: 6 });

function Results({ state }: { state: ExplorerState }) {
  if (state.status === "idle") return null;
  if (state.status === "error") {
    return (
      <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span className="min-w-0 [overflow-wrap:anywhere]">{state.message}</span>
      </p>
    );
  }

  const { result, costUsd } = state;
  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-surface motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-300">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <p className="text-sm text-muted-foreground" role="status">
          {result.rows.length} fila(s){result.truncated ? ` (se muestran las primeras ${MAX_ROWS})` : ""} ·{" "}
          {bytes.format(result.bytesScanned / 1024 / 1024)} MB escaneados · {result.executionMs} ms · costo
          aprox. {usd.format(costUsd)}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={result.rows.length === 0}
          onClick={() => downloadCsv(`consulta-${result.queryId.slice(0, 8)}`, result.columns.map((c) => c.name), result.rows)}
        >
          <Download aria-hidden /> Descargar CSV
        </Button>
      </div>
      <div className="max-h-[32rem] overflow-auto">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-muted/90 backdrop-blur">
            <TableRow>
              {result.columns.map((column) => (
                <TableHead key={column.name} title={column.type} className="font-mono">
                  {column.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((row, i) => (
              <TableRow key={i}>
                {row.map((cell, j) => (
                  <TableCell key={j} className="font-mono text-xs">
                    {cell ?? <span className="text-muted-foreground">null</span>}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export function SqlExplorer() {
  const [state, action, pending] = useActionState(runQueryAction, { status: "idle" });
  const [sql, setSql] = useState(EXAMPLE_QUERIES[0].sql);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Consultas de ejemplo">
        <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Sparkles className="size-3.5" aria-hidden />
          Ejemplos
        </span>
        {EXAMPLE_QUERIES.map((example) => (
          <Button
            key={example.title}
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={sql === example.sql}
            className="rounded-full aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
            onClick={() => setSql(example.sql)}
          >
            {example.title}
          </Button>
        ))}
      </div>
      <form
        action={action}
        className="overflow-hidden rounded-2xl border border-board-line bg-board text-board-foreground shadow-raised focus-within:ring-3 focus-within:ring-ring/25"
      >
        <div className="flex items-center gap-2 border-b border-board-line px-4 py-2.5">
          <span aria-hidden className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-signal" />
            <span className="size-2.5 rounded-full bg-board-line" />
            <span className="size-2.5 rounded-full bg-board-line" />
          </span>
          <span className="ml-1 text-xs text-board-muted">Athena · SQL</span>
        </div>
        <label htmlFor="sql" className="sr-only">
          Consulta SQL
        </label>
        <Textarea
          id="sql"
          name="sql"
          value={sql}
          onChange={(event) => setSql(event.target.value)}
          spellCheck={false}
          rows={8}
          className="min-h-48 rounded-none border-0 bg-transparent px-4 py-3.5 font-mono text-[0.8125rem] leading-relaxed text-board-foreground shadow-none caret-signal selection:bg-signal/30 focus-visible:ring-0 dark:bg-transparent"
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) event.currentTarget.form?.requestSubmit();
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-board-line bg-board-raised px-4 py-3">
          <p className="text-xs text-board-muted">
            Solo lectura (SELECT/WITH) · máx. {MAX_ROWS} filas · tope de 1 GB escaneado por consulta · Ctrl+Enter
            para ejecutar
          </p>
          <Button type="submit" disabled={pending} className="bg-board-foreground text-board hover:bg-board-foreground/90">
            <Play className={pending ? "motion-safe:animate-pulse" : undefined} aria-hidden />
            {pending ? "Ejecutando…" : "Ejecutar"}
          </Button>
        </div>
      </form>
      <Results state={state} />
    </div>
  );
}
