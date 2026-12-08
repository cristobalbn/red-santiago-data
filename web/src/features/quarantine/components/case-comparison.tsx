import { Badge } from "@/components/ui/badge";

import { compareDirection, DIRECTIONS, type CaseItem, type Direction, type Stop } from "../domain";
import { ComparisonMap } from "./comparison-map";

const stopLabel = ({ code, name, lat, lon }: Stop) =>
  [code, name, lat !== null && lon !== null ? `${lat}, ${lon}` : null].filter(Boolean).join(" · ") || "Paradero sin datos";

/** Longer lists start folded, so the map and the decision stay within reach. */
const OPEN_LIMIT = 6;

function Changes({ title, removed, added }: { title: string; removed: string[]; added: string[] }) {
  const total = removed.length + added.length;
  const lists = (
    <div className="grid gap-2 sm:grid-cols-2">
      <div>
        <p className="text-muted-foreground">Antes</p>
        <ul className="list-disc pl-5">{removed.map((label, index) => <li key={index}>{label}</li>)}</ul>
      </div>
      <div>
        <p className="text-muted-foreground">Después</p>
        <ul className="list-disc pl-5">{added.map((label, index) => <li key={index}>{label}</li>)}</ul>
      </div>
    </div>
  );
  return (
    <div>
      <h5 className="font-medium">{title}</h5>
      {total === 0 ? (
        <p className="text-muted-foreground">Sin altas, bajas ni cambios de datos.</p>
      ) : total <= OPEN_LIMIT ? lists : (
        <details>
          <summary className="cursor-pointer rounded-sm py-1">Ver el detalle: {removed.length} antes, {added.length} después</summary>
          {lists}
        </details>
      )}
    </div>
  );
}

function DirectionChanges({ direction, before, after }: {
  direction: keyof typeof DIRECTIONS;
  before?: Direction;
  after?: Direction;
}) {
  const { stops, schedules } = compareDirection(before, after);
  const scheduleLabel = ({ dayType, start, end }: Direction["schedules"][number]) => `${dayType} · ${start} a ${end}`;
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold">{DIRECTIONS[direction]}</h4>
        <Badge variant="outline">{before?.stops.length ?? 0} → {after?.stops.length ?? 0} paraderos</Badge>
        <Badge variant="outline">{before?.schedules.length ?? 0} → {after?.schedules.length ?? 0} horarios</Badge>
      </div>
      <p className="text-muted-foreground">Destino antes · {before?.destination ?? "Sin datos"}<br />Destino después · {after?.destination ?? "Sin datos"}</p>
      <Changes title="Cambios en paraderos" removed={stops.removed.map(stopLabel)} added={stops.added.map(stopLabel)} />
      <Changes title="Cambios en horarios" removed={schedules.removed.map(scheduleLabel)} added={schedules.added.map(scheduleLabel)} />
    </div>
  );
}

/** `showFindings` is off for a single route: the case already lists them. */
export function CaseComparison({ item, showFindings }: { item: CaseItem; showFindings: boolean }) {
  const { code, findings, before, after } = item;
  const directions = (Object.keys(DIRECTIONS) as (keyof typeof DIRECTIONS)[]).flatMap((direction) => {
    const previous = before?.directions.find((entry) => entry.direction === direction);
    const next = after?.directions.find((entry) => entry.direction === direction);
    return previous || next ? [{ direction, previous, next }] : [];
  });

  return (
    <section className="flex flex-col gap-4 border-t pt-4">
      <h3 className="text-lg font-semibold">Recorrido {code}</h3>
      {showFindings && findings.length > 0 && <ul className="list-disc pl-5 text-sm">{findings.map(({ detail }, index) => <li key={index}>{detail}</li>)}</ul>}
      {before || after ? (
        <>
          <p className="text-sm text-muted-foreground">Operador antes · {before?.operator ?? "Sin datos"}<br />Operador después · {after?.operator ?? "Sin datos"}</p>
          <ComparisonMap code={code} before={before} after={after} />
          {directions.map(({ direction, previous, next }) => (
            <DirectionChanges key={direction} direction={direction} before={previous} after={next} />
          ))}
        </>
      ) : <p className="text-sm text-muted-foreground">Este ejemplo no tiene datos comparables.</p>}
    </section>
  );
}
