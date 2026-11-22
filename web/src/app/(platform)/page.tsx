import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const kpis = [
  { title: "Recorridos", description: "Vigentes en la red" },
  { title: "Paraderos", description: "Únicos en la red vigente" },
  { title: "Cambios detectados", description: "Últimos 30 días" },
  { title: "Último barrido", description: "Estado de la ingesta diaria" },
];

export default function OverviewPage() {
  return (
    <>
      <PageHeader
        title="Resumen"
        description="Estado general de la plataforma de datos de la red de buses de Santiago."
      />
      <section aria-label="Indicadores principales" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <Card key={kpi.title}>
            <CardHeader>
              <CardDescription>{kpi.description}</CardDescription>
              <CardTitle>{kpi.title}</CardTitle>
            </CardHeader>
            <CardContent>
              <Skeleton className="h-8 w-24" />
            </CardContent>
          </Card>
        ))}
      </section>
    </>
  );
}
