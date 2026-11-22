"use client";

import { Play } from "lucide-react";
import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

import { type ExplorerState, runQueryAction } from "../actions";
import { EXAMPLE_QUERIES } from "../examples";
import { MAX_ROWS } from "../sql";

const bytes = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
const usd = new Intl.NumberFormat("es-CL", { style: "currency", currency: "USD", maximumFractionDigits: 6 });

function Results({ state }: { state: ExplorerState }) {
  if (state.status === "idle") return null;
  if (state.status === "error") {
    return (
      <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
        {state.message}
      </p>
    );
  }

  const { result, costUsd } = state;
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground" role="status">
        {result.rows.length} fila(s){result.truncated ? ` (se muestran las primeras ${MAX_ROWS})` : ""} ·{" "}
        {bytes.format(result.bytesScanned / 1024 / 1024)} MB escaneados · {result.executionMs} ms · costo
        aprox. {usd.format(costUsd)}
      </p>
      <div className="max-h-[32rem] overflow-auto rounded-xl border">
        <Table>
          <TableHeader className="sticky top-0 bg-background">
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
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" aria-label="Consultas de ejemplo">
        {EXAMPLE_QUERIES.map((example) => (
          <Button key={example.title} type="button" variant="outline" size="sm" onClick={() => setSql(example.sql)}>
            {example.title}
          </Button>
        ))}
      </div>
      <form action={action} className="space-y-3">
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
          className="font-mono text-sm"
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) event.currentTarget.form?.requestSubmit();
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Solo lectura (SELECT/WITH) · máx. {MAX_ROWS} filas · tope de 1 GB escaneado por consulta · Ctrl+Enter
            para ejecutar
          </p>
          <Button type="submit" disabled={pending}>
            <Play aria-hidden />
            {pending ? "Ejecutando…" : "Ejecutar"}
          </Button>
        </div>
      </form>
      <Results state={state} />
    </div>
  );
}
