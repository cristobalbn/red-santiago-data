import Link from "next/link";
import type { ReactNode } from "react";

import { Panel } from "@/components/dashboard/panel";
import { cn } from "@/lib/utils";

import { LAYERS } from "../domain";
import { consumersOf, LINEAGE } from "../lineage";

const box = "flex min-h-10 flex-col justify-center rounded-lg border bg-muted/35 px-3 py-2 text-sm break-all transition-colors motion-reduce:transition-none";

/** `silver.x` and `gold.x` are catalog tables; anything else is shown as plain text. */
function Node({ name, children }: { name: string; children?: ReactNode }) {
  const [layer, table] = name.split(".");
  const database = LAYERS.find((candidate) => candidate.layer === layer)?.database;
  return (
    <li className="lineage-node py-1">
      {database ? (
        <Link className={cn(box, "font-mono underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring")} href={`/catalog/${database}/${table}`}>
          {name}
        </Link>
      ) : <span className={cn(box, !children && "font-mono")}>{children ?? name}</span>}
    </li>
  );
}

function Column({ title, className, children }: { title: string; className: string; children: ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col", className)}>
      <h3 className="mb-1 text-xs text-muted-foreground">{title}</h3>
      <ul className="flex flex-1 flex-col justify-center">{children}</ul>
    </div>
  );
}

/** The edge between two columns: it runs across on wide screens and down when stacked. */
function Edge() {
  return <span aria-hidden className="mx-auto h-5 w-px bg-foreground/20 lg:mx-0 lg:mt-5 lg:h-px lg:w-full lg:self-center" />;
}

export function DatasetLineage({ database, name }: { database: string; name: string }) {
  const key = `${LAYERS.find((layer) => layer.database === database)?.layer}.${name}`;
  const lineage = LINEAGE[key];
  const consumers = consumersOf(key);

  return (
    <Panel id="dataset-lineage" title="Linaje" description="Declarado según el código que construye las tablas.">
      {lineage ? (
        <div className="grid lg:grid-cols-[minmax(0,1fr)_2rem_minmax(0,1fr)_2rem_minmax(0,1fr)]">
          <Column title="Se alimenta de" className="lineage-in">
            {lineage.sources.map((source) => <Node key={source} name={source} />)}
          </Column>
          <Edge />
          <div className="flex min-w-0 flex-col">
            <h3 className="mb-1 text-xs text-muted-foreground">Esta tabla</h3>
            <div className="flex flex-1 flex-col justify-center">
              <div className="rounded-lg border border-identity-accent bg-identity-accent/8 px-3 py-2.5 shadow-[0_0_18px_-6px_var(--identity-accent)]">
                <p className="font-mono text-sm font-medium break-all">{key}</p>
                <p className="mt-1 text-xs text-muted-foreground">La construye: {lineage.producer}</p>
              </div>
            </div>
          </div>
          <Edge />
          <Column title="La usan" className="lineage-out">
            {consumers.map((consumer) => <Node key={consumer} name={consumer} />)}
            {lineage.feedsNetwork ? <Node name="network">La red publicada para la aplicación</Node> : null}
            {consumers.length || lineage.feedsNetwork ? null : <Node name="none">Sin consumidores declarados</Node>}
          </Column>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No hay linaje declarado para esta tabla.</p>
      )}
    </Panel>
  );
}
