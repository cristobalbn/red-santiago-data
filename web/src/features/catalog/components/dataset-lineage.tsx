import Link from "next/link";

import { Panel } from "@/components/dashboard/panel";

import { LAYERS } from "../domain";
import { consumersOf, LINEAGE } from "../lineage";

/** `silver.x` and `gold.x` are catalog tables; anything else is shown as plain text. */
function Node({ name }: { name: string }) {
  const [layer, table] = name.split(".");
  const database = LAYERS.find((candidate) => candidate.layer === layer)?.database;
  return (
    <li className="font-mono break-all">
      {database ? (
        <Link className="underline underline-offset-4" href={`/catalog/${database}/${table}`}>
          {name}
        </Link>
      ) : name}
    </li>
  );
}

export function DatasetLineage({ database, name }: { database: string; name: string }) {
  const key = `${LAYERS.find((layer) => layer.database === database)?.layer}.${name}`;
  const lineage = LINEAGE[key];
  const consumers = consumersOf(key);

  return (
    <Panel id="dataset-lineage" title="Linaje" description="Declarado según el código que construye las tablas.">
      {lineage ? (
        <dl className="grid gap-x-3 gap-y-2 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
          <dt className="text-muted-foreground">La construye</dt>
          <dd>{lineage.producer}</dd>
          <dt className="text-muted-foreground">Se alimenta de</dt>
          <dd><ul>{lineage.sources.map((source) => <Node key={source} name={source} />)}</ul></dd>
          <dt className="text-muted-foreground">La usan</dt>
          <dd>
            {consumers.length || lineage.feedsNetwork ? (
              <ul>
                {consumers.map((consumer) => <Node key={consumer} name={consumer} />)}
                {lineage.feedsNetwork ? <li>La red publicada para la aplicación</li> : null}
              </ul>
            ) : "Sin consumidores declarados"}
          </dd>
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">No hay linaje declarado para esta tabla.</p>
      )}
    </Panel>
  );
}
