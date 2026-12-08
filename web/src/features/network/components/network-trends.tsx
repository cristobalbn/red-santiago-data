import { Panel } from "@/components/dashboard/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";

import { getNetworkTrends } from "../server/queries";

const monthLabel = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });

export async function NetworkTrends() {
  const months = await getNetworkTrends();
  return (
    <Panel
      id="network-trends"
      title="Cambios observados por mes"
      description="Historial de versiones de recorridos de toda la red, independiente de los filtros. Se agrupa por fecha de observación y solo incluye meses con registros. Una primera observación puede corresponder a un recorrido que ya existía."
    >
      {months?.length ? (
        <Table aria-labelledby="network-trends">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Mes</TableHead>
              <TableHead scope="col" className="whitespace-normal text-right">Primeras observaciones</TableHead>
              <TableHead scope="col" className="whitespace-normal text-right">Cambios de versión</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {months.map(({ month, first, changed }) => (
              <TableRow key={month}>
                <TableCell className="whitespace-normal">{monthLabel.format(new Date(`${month}-01T00:00:00Z`))}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(first)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(changed)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="text-sm text-muted-foreground">
          {months ? "La publicación aún no registra versiones de recorridos." : "Historial no disponible para esta publicación."}
        </p>
      )}
    </Panel>
  );
}
