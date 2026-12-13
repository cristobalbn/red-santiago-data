import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import QuarantinePage from "./page";

const { getQuarantine, getCaseDetail, getOperatorStatus } = vi.hoisted(() => ({
  getQuarantine: vi.fn(),
  getCaseDetail: vi.fn(),
  getOperatorStatus: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({ requireView: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/features/quarantine/server/queries", () => ({ getQuarantine, getCaseDetail, getOperatorStatus }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => createElement("a", { href }, children) }));
vi.mock("@/features/quarantine/components/case-comparison", () => ({ CaseComparison: () => createElement("p", null, "Comparison") }));
vi.mock("@/features/quarantine/components/decision-form", () => ({ DecisionForm: () => createElement("button", null, "Rechazar") }));

const selected = {
  id: "route-101", title: "Recorrido de prueba", revision: "current", itemCount: 1,
  updatedAt: "2026-12-08T09:00:00Z", findings: [], codes: ["101"], approvable: true,
};

async function render() {
  const element = QuarantinePage({ searchParams: Promise.resolve({ caso: selected.id }), params: Promise.resolve({}) });
  const stream = await renderToReadableStream(element);
  await stream.allReady;
  return new Response(stream).text();
}

describe("quarantine partial failures", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getQuarantine.mockResolvedValue({ open: [selected], decided: [] });
    getOperatorStatus.mockResolvedValue({ ok: true, busy: false });
  });

  it("offers a decision when the detail matches and the operator is available", async () => {
    getCaseDetail.mockResolvedValue({ id: selected.id, revision: selected.revision, items: [{ code: "101" }] });
    const html = await render();
    expect(html).toContain("Comparison");
    expect(html).toContain("Rechazar");
  });

  it("keeps the queue visible and prevents decisions when the detail fails to load", async () => {
    getCaseDetail.mockRejectedValue(new Error("storage unavailable"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const html = await render();
      expect(html).toContain("Recorrido de prueba");
      expect(html).toContain("El detalle de esta versión no está disponible");
      expect(html).not.toContain("Rechazar");
      expect(html).not.toContain("storage unavailable");
    } finally {
      log.mockRestore();
    }
  });

  it("does not offer decisions on a detail from another revision", async () => {
    getCaseDetail.mockResolvedValue({ id: selected.id, revision: "outdated", items: [] });
    const html = await render();
    expect(html).toContain("Recorrido de prueba");
    expect(html).toContain("El detalle de esta versión no está disponible");
    expect(html).not.toContain("Rechazar");
  });

  it("keeps the comparison visible but disables decisions when the operator is unavailable", async () => {
    getCaseDetail.mockResolvedValue({ id: selected.id, revision: selected.revision, items: [{ code: "101" }] });
    getOperatorStatus.mockResolvedValue({ ok: false, message: "Operador no disponible" });
    const html = await render();
    expect(html).toContain("Operador no disponible");
    expect(html).toContain("Comparison");
    expect(html).not.toContain("Rechazar");
  });
});
