import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CaseComparison } from "@/features/quarantine/components/case-comparison";
import { DecisionForm } from "@/features/quarantine/components/decision-form";
import type { QuarantineCase } from "@/features/quarantine/domain";
import { getCaseDetail, getOperatorStatus, getQuarantine } from "@/features/quarantine/server/queries";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";

export const metadata: Metadata = { title: "Revisión" };

function DecidedCase({ item }: { item: QuarantineCase }) {
  const { status, decision } = item;
  return (
    <li className="flex flex-col gap-2 border-b py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium">{item.title}</p>
        <Badge variant="outline">{status === "approved" ? "Aprobado" : "Rechazado"}</Badge>
      </div>
      {decision && <p className="break-words text-sm">{decision.reason}</p>}
      {decision && <p className="text-sm text-muted-foreground">{decision.by} · {formatDateTime(new Date(decision.at))}</p>}
    </li>
  );
}

async function Review({ searchParams }: Pick<PageProps<"/quarantine">, "searchParams">) {
  await requireView(PERMISSIONS.reviewQuarantine);
  const [{ caso }, history, status] = await Promise.all([
    searchParams,
    getQuarantine().then((index) => ({ index })).catch((error: unknown) => {
      console.error("Could not read quarantine index", error);
      return null;
    }),
    getOperatorStatus(PERMISSIONS.reviewQuarantine),
  ]);
  const open = history?.index?.open ?? [];
  const selected = typeof caso === "string" ? open.find(({ id }) => id === caso) : undefined;
  const detail = selected ? await getCaseDetail(selected.id).catch((error: unknown) => {
    console.error("Could not read quarantine detail", error);
    return null;
  }) : null;
  const matchingDetail = detail && detail.id === selected?.id && detail.revision === selected.revision ? detail : null;

  return (
    <div className="flex flex-col gap-5">
      {!status.ok && <p role="status" className="text-sm text-muted-foreground">{status.message}</p>}
      {status.ok && status.busy && <p role="status" className="text-sm text-muted-foreground">Hay una carga en curso. Las decisiones se habilitan cuando termine.</p>}
      {!history ? <p role="alert">No se pudo leer la cuarentena.</p> : (
        <>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2.5fr)]">
            <Card>
              <CardHeader><CardTitle>Pendientes · {open.length}</CardTitle></CardHeader>
              <CardContent>
                {open.length ? (
                  <ul className="flex flex-col gap-2">
                    {open.map((item) => (
                      <li key={item.id}>
                        <Link
                          className={cn(buttonVariants({ variant: selected?.id === item.id ? "secondary" : "ghost" }), "h-auto w-full justify-start py-2 whitespace-normal text-left")}
                          href={`/quarantine?caso=${item.id}`}
                          prefetch={false}
                          aria-current={selected?.id === item.id ? "true" : undefined}
                        >
                          {item.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">No hay casos pendientes.</p>}
              </CardContent>
            </Card>
            {selected && (
              <Card key={selected.id} className="beam relative min-w-0">
                <CardHeader>
                  <CardTitle><h2>{selected.title}</h2></CardTitle>
                  <p className="text-sm text-muted-foreground">{selected.itemCount === 1 ? "1 recorrido retenido" : `${selected.itemCount} recorridos retenidos`} · {formatDateTime(new Date(selected.updatedAt))}</p>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  {selected.itemCount > 1 && <p className="break-words text-sm">{selected.codes.join(", ")}</p>}
                  {selected.findings.length > 0 && (
                    <ul className="list-disc pl-5 text-sm">{selected.findings.map(({ detail }, index) => <li key={index}>{detail}</li>)}</ul>
                  )}
                  {matchingDetail ? (
                    <>
                      {matchingDetail.items.map((item, index) => (
                        <CaseComparison key={`${matchingDetail.revision}-${item.code}-${index}`} item={item} showFindings={selected.itemCount > 1} />
                      ))}
                      {status.ok && !status.busy && <DecisionForm key={selected.id} caseId={selected.id} revision={matchingDetail.revision} approvable={selected.approvable} />}
                    </>
                  ) : <p role="status">El detalle de esta versión no está disponible. Actualiza la página para volver a consultarlo.</p>}
                </CardContent>
              </Card>
            )}
          </div>
          <Card>
            <CardHeader><CardTitle>Historial de decisiones</CardTitle></CardHeader>
            <CardContent>
              {history.index?.decided.length ? (
                <ul>{history.index.decided.map((item) => <DecidedCase key={`${item.id}-${item.revision}`} item={item} />)}</ul>
              ) : <p className="text-sm text-muted-foreground">Aún no hay decisiones registradas.</p>}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

export default function QuarantinePage({ searchParams }: PageProps<"/quarantine">) {
  return (
    <>
      <PageHeader title="Revisión" description="Compara los datos retenidos con la versión publicada antes de decidir." />
      <Suspense fallback={<Skeleton className="h-48 w-full" />}>
        <Review searchParams={searchParams} />
      </Suspense>
    </>
  );
}
