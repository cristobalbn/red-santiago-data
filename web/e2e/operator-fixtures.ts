import type { CaseDetail, LoadHistory, QuarantineCase, QuarantineIndex } from "../src/features/quarantine/domain";

const date = "2026-12-08T09:00:00Z";
const item: QuarantineCase = {
  id: "route-101", kind: "values", status: "pending", revision: "a1b2c3d4e5f6",
  title: "Recorrido 101 con menos paraderos", createdAt: date, updatedAt: date,
  runId: "f66db405-789a-43d0-8cf7-707047f9c343", approvable: false, itemCount: 1,
  codes: ["101"], findings: [{ rule: "stops_drop", detail: "Un paradero menos en la ida", routes: 1 }],
};
const first = { code: "PB10", name: "Primera parada", lon: -70.65, lat: -33.45 };
const removed = { code: "PB20", name: "Segunda parada", lon: -70.64, lat: -33.44 };
const detail: CaseDetail = {
  id: item.id,
  revision: item.revision,
  items: [{
    code: "101",
    findings: [],
    before: { operator: null, directions: [{ direction: "ida", destination: null, path: [[first.lon, first.lat], [removed.lon, removed.lat]], stops: [first, removed], schedules: [] }] },
    after: { operator: null, directions: [{ direction: "ida", destination: null, path: [], stops: [first], schedules: [] }] },
  }],
};
const quarantine: QuarantineIndex = { updatedAt: date, open: [item], decided: [] };
const loads: LoadHistory = { updatedAt: date, loads: [] };

export const operatorFiles = new Map<string, unknown>([
  ["serving/quarantine.json", quarantine],
  ["serving/quarantine/route-101.json", detail],
  ["serving/loads.json", loads],
]);

/** The spec changes this state; each run starts from the same data. */
export function resetOperator() {
  quarantine.open = [item];
  quarantine.decided = [];
  loads.loads = [];
}

export function operatorResponse(request: Record<string, unknown>) {
  if (request.action === "status") return { ok: true, busy: false, nextFullAt: null };
  const { reason, actor } = request;
  if (typeof reason !== "string" || typeof actor !== "string") return { ok: false, code: "invalid", message: "Falta el motivo de la solicitud." };
  if (request.action === "decide" && request.caseId === item.id && request.revision === item.revision && request.decision === "reject") {
    quarantine.open = [];
    quarantine.decided = [{ ...item, status: "rejected", decision: { by: actor, reason, at: date } }];
    return { ok: true, published: 0, rebuildStarted: false };
  }
  if (request.action === "load" && request.type === "routes" && Array.isArray(request.codes) && request.codes.join() === "101,B08") {
    const id = "f66db405-789a-43d0-8cf7-707047f9c344";
    loads.loads = [{ id, type: "routes", codes: request.codes, actor, reason, requestedAt: date, runId: null }];
    return { ok: true, loadId: id, runId: null };
  }
  return { ok: false, code: "invalid", message: "Solicitud de prueba inválida." };
}
