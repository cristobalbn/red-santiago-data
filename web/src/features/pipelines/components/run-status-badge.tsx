import { Badge } from "@/components/ui/badge";

const LABELS: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  succeeded: { label: "Exitosa", variant: "default" },
  running: { label: "En curso", variant: "secondary" },
  pending: { label: "Pendiente", variant: "outline" },
  failed: { label: "Fallida", variant: "destructive" },
  aborted: { label: "Abortada", variant: "destructive" },
};

export function RunStatusBadge({ status }: { status: string }) {
  const { label, variant } = LABELS[status] ?? { label: status, variant: "outline" as const };
  return <Badge variant={variant}>{label}</Badge>;
}
