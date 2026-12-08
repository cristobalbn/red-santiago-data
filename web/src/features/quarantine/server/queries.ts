import "server-only";

import { cache } from "react";

import { PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import { getCachedJson } from "@/server/integrations/s3";

import { caseIdSchema, type CaseDetail, type LoadHistory, type QuarantineIndex } from "../domain";
import { fixtureEndpoint, invokeOperator, isLocalRuntime, operatorAvailable, operatorStatus, UNAVAILABLE } from "./operator";

async function readDocument<T>(key: string): Promise<T | null> {
  if (isLocalRuntime() && !fixtureEndpoint("S3")) return null;
  return getCachedJson<T>(key, 0);
}

export const getQuarantine = cache(async () => {
  await requireView(PERMISSIONS.reviewQuarantine);
  return readDocument<QuarantineIndex>("serving/quarantine.json");
});

export async function getCaseDetail(id: string) {
  await requireView(PERMISSIONS.reviewQuarantine);
  const parsed = caseIdSchema.safeParse(id);
  if (!parsed.success) return null;
  return readDocument<CaseDetail>(`serving/quarantine/${parsed.data}.json`);
}

export async function getLoadHistory() {
  await requireView(PERMISSIONS.runLoads);
  return readDocument<LoadHistory>("serving/loads.json");
}

type OperatorPermission = typeof PERMISSIONS.reviewQuarantine | typeof PERMISSIONS.runLoads;

export async function getOperatorStatus(permission: OperatorPermission) {
  await requireView(permission);
  if (!operatorAvailable()) return { ok: false as const, message: UNAVAILABLE };
  try {
    return await invokeOperator({ action: "status" }, operatorStatus);
  } catch {
    return { ok: false as const, message: "No se pudo consultar el estado del operador." };
  }
}
