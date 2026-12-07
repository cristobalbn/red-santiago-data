import "server-only";

import { and, count, eq, isNotNull, sql } from "drizzle-orm";

import type { AreaPage } from "@/server/auth/permissions";
import { db, type Database } from "@/server/db/client";
import { auditLogs, invitations, roles, userRoles } from "@/server/db/schema";

import { areaNameKey } from "../domain";
import { postgresErrorCode } from "./roles";

/**
 * Areas are rows of `roles` marked with `base_role` (decision 026). Every change
 * commits together with its audit entry. Requests read permissions from the
 * database, so it applies from the next one.
 */

export type AreaResult = { status: "ok" | "error"; message: string };

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const GONE: AreaResult = { status: "error", message: "El área ya no existe." };
const TAKEN: AreaResult = { status: "error", message: "Ya existe un rol o área con ese nombre." };

/** One naming change at a time, so two similar names cannot both pass the check. */
async function isNameTaken(tx: Transaction, name: string, ownId?: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('roles.area_name'))`);
  const key = areaNameKey(name);
  const existing = await tx.select({ id: roles.id, name: roles.name }).from(roles);
  return existing.some((role) => role.id !== ownId && areaNameKey(role.name) === key);
}

/** The area, locked against other edits, deletion and new assignments. Default roles never match. */
async function lockArea(tx: Transaction, id: string) {
  const [area] = await tx
    .select({ name: roles.name, permissions: roles.permissions })
    .from(roles)
    .where(and(eq(roles.id, id), isNotNull(roles.baseRole)))
    .for("update");
  return area;
}

const audit = (actorId: string, action: string, areaId: string, metadata: object) =>
  ({ userId: actorId, action, entity: "role", entityId: areaId, metadata });

async function named<T extends AreaResult>(work: () => Promise<T>): Promise<T | AreaResult> {
  try {
    return await work();
  } catch (error) {
    // A role inserted outside this lock (for example the default ones) took the name.
    if (postgresErrorCode(error) !== "23505") throw error;
    return TAKEN;
  }
}

export async function createArea(change: { actorId: string; name: string; pages: AreaPage[] }): Promise<AreaResult> {
  const { actorId, name, pages } = change;
  return named(() => db().transaction(async (tx): Promise<AreaResult> => {
    if (await isNameTaken(tx, name)) return TAKEN;
    const [area] = await tx.insert(roles)
      .values({ name, baseRole: "analyst", permissions: pages })
      .returning({ id: roles.id });
    await tx.insert(auditLogs).values(audit(actorId, "admin.area_created", area.id, { name, pages }));
    return { status: "ok", message: `Área ${name} creada.` };
  }));
}

export async function updateArea(change: {
  actorId: string;
  areaId: string;
  name: string;
  pages: AreaPage[];
  expectedName: string;
  expected: string[];
}): Promise<AreaResult> {
  const { actorId, areaId, name, pages } = change;
  return named(() => db().transaction(async (tx): Promise<AreaResult> => {
    const area = await lockArea(tx, areaId);
    if (!area) return GONE;
    if (area.name !== change.expectedName || area.permissions.toSorted().join() !== change.expected.join()) {
      return { status: "error", message: "El área cambió mientras la editabas. Revisa sus datos vigentes." };
    }
    const added = pages.filter((page) => !area.permissions.includes(page));
    const removed = area.permissions.filter((code) => !(pages as string[]).includes(code));
    const renamed = name !== area.name;
    if (!renamed && !added.length && !removed.length) return { status: "ok", message: "Sin cambios." };
    if (renamed && await isNameTaken(tx, name, areaId)) return TAKEN;

    await tx.update(roles).set({ name, permissions: pages }).where(eq(roles.id, areaId));
    await tx.insert(auditLogs).values(audit(actorId, "admin.area_updated", areaId, {
      name,
      ...(renamed ? { previousName: area.name } : {}),
      added,
      removed,
    }));
    return { status: "ok", message: "Área actualizada." };
  }));
}

/** Only an unused area can go; closed invitations keep their row without a role. */
export async function deleteArea(actorId: string, areaId: string): Promise<AreaResult> {
  return db().transaction(async (tx): Promise<AreaResult> => {
    const area = await lockArea(tx, areaId);
    if (!area) return GONE;
    // Assignments in flight wait on the lock above; committed ones are counted here.
    const [assigned] = await tx.select({ total: count() }).from(userRoles).where(eq(userRoles.roleId, areaId));
    const [open] = await tx.select({ total: count() }).from(invitations)
      .where(and(eq(invitations.roleId, areaId), eq(invitations.status, "open")));
    if (assigned.total || open.total) {
      return { status: "error", message: "El área tiene usuarios o invitaciones abiertas: reasígnalos o descártalas antes." };
    }
    await tx.delete(roles).where(eq(roles.id, areaId));
    await tx.insert(auditLogs).values(audit(actorId, "admin.area_deleted", areaId, { name: area.name }));
    return { status: "ok", message: `Área ${area.name} eliminada.` };
  });
}
