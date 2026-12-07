import { StatusPill, type StatusTone } from "@/components/dashboard/status-pill";

const LABELS: Record<string, { label: string; tone: StatusTone }> = {
  succeeded: { label: "Exitosa", tone: "positive" },
  partial: { label: "Parcial", tone: "caution" },
  running: { label: "En curso", tone: "progress" },
  pending: { label: "Pendiente", tone: "neutral" },
  failed: { label: "Fallida", tone: "critical" },
  aborted: { label: "Abortada", tone: "critical" },
};

export function RunStatusBadge({ status }: { status: string }) {
  const { label, tone } = LABELS[status] ?? { label: status, tone: "neutral" as const };
  return <StatusPill tone={tone}>{label}</StatusPill>;
}
