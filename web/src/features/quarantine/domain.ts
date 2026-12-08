import { z } from "zod";

export const caseIdSchema = z.string().regex(/^[a-z]+(-[A-Za-z0-9]+)?$/);
const reason = z.string().trim().min(5).max(500);

export const decisionInput = z.object({
  caseId: caseIdSchema,
  revision: z.string().min(1),
  decision: z.enum(["approve", "reject"]),
  reason,
});

export const LOAD_LABELS = {
  routes: "Recorridos seleccionados",
  full: "Barrido completo",
  reprocess: "Reprocesar datos publicados",
} as const;

export const loadInput = z.discriminatedUnion("type", [
  z.object({ type: z.literal("routes"), codes: z.array(z.string().regex(/^[A-Za-z0-9]{1,8}$/)).min(1).max(20), reason }),
  z.object({ type: z.enum(["full", "reprocess"]), reason }),
]);

export function parseRouteCodes(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value.trim().split(/[\s,]+/).filter(Boolean) : [];
}

type Finding = { rule: string; detail: string };

export type QuarantineCase = {
  id: string;
  kind: "values" | "structure" | "contract" | "sweep";
  status: "pending" | "approved" | "rejected";
  revision: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  runId: string;
  approvable: boolean;
  itemCount: number;
  codes: string[];
  findings: (Finding & { routes: number })[];
  decision?: { by: string; reason: string; at: string };
};

export type QuarantineIndex = { updatedAt: string; open: QuarantineCase[]; decided: QuarantineCase[] };
export type Stop = { code: string | null; name: string | null; lat: number | null; lon: number | null };
export type Schedule = { dayType: string; start: string; end: string };
export const DIRECTIONS = { ida: "Ida", regreso: "Regreso" } as const;
export type Direction = {
  direction: keyof typeof DIRECTIONS;
  destination: string | null;
  stops: Stop[];
  path: [number, number][];
  schedules: Schedule[];
};
export type Snapshot = { operator: string | null; directions: Direction[] };
export type CaseItem = { code: string; findings: Finding[]; before: Snapshot | null; after: Snapshot | null };
export type CaseDetail = { id: string; revision: string; items: CaseItem[] };
export type LoadHistory = {
  updatedAt: string;
  loads: {
    id: string;
    type: keyof typeof LOAD_LABELS;
    codes: string[];
    reason: string;
    actor: string;
    requestedAt: string;
    runId: string | null;
  }[];
};

/** Match repeated rows one at a time so duplicates and field changes stay visible. */
function difference<T>(before: T[], after: T[], key: (item: T) => string) {
  const remaining = after.map((item) => ({ item, key: key(item) }));
  const removed = before.filter((item) => {
    const match = remaining.findIndex((row) => row.key === key(item));
    if (match === -1) return true;
    remaining.splice(match, 1);
    return false;
  });
  return { removed, added: remaining.map(({ item }) => item) };
}

export function compareDirection(before?: Direction, after?: Direction) {
  return {
    stops: difference(before?.stops ?? [], after?.stops ?? [], ({ code, name, lon, lat }) =>
      JSON.stringify([code, name, lon, lat])),
    schedules: difference(before?.schedules ?? [], after?.schedules ?? [], ({ dayType, start, end }) =>
      JSON.stringify([dayType, start, end])),
  };
}
