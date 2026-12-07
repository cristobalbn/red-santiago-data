import "server-only";

import { and, DrizzleQueryError, eq, isNull, sql } from "drizzle-orm";
import { DatabaseError } from "pg";

import { db } from "@/server/db/client";
import { auditLogs, invitations, roles, userRoles, users } from "@/server/db/schema";
import { inviteCognitoUser } from "@/server/integrations/cognito";

/**
 * An invitation spans Cognito and PostgreSQL, which cannot commit together, and
 * AdminCreateUser has no idempotency key. The intent is stored first; the only
 * evidence that an identity belongs to it is the `sub` returned by its own call.
 * Without that, the invitation stays open and unknown: the email alone never
 * links an identity to a role (decision 024).
 */

export type InvitationResult = { status: "ok" | "partial" | "error"; message: string };

type Invitation = { id: string; email: string; role: string; roleId: string };
type Problem = NonNullable<typeof invitations.$inferSelect.problem>;

const CLOSED: InvitationResult = { status: "error", message: "La invitación ya se completó o se descartó." };
const LOCAL_ACCOUNT: InvitationResult = {
  status: "error",
  message: "Ya hay una cuenta local con ese correo y no se puede demostrar que sea de esta invitación. Revísala en Usuarios.",
};

function postgresErrorCode(error: unknown) {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return cause instanceof DatabaseError ? cause.code : undefined;
}

const sameEmail = (email: string) => eq(sql`lower(${users.email})`, email);

const audit = (actorId: string, action: string, entity: "user" | "invitation", entityId: string, metadata: object) =>
  ({ userId: actorId, action, entity, entityId, metadata });

async function hasLocalAccount(email: string) {
  const [user] = await db().select({ id: users.id }).from(users).where(sameEmail(email)).limit(1);
  return Boolean(user);
}

/** Best effort: the invitation is already visible as open without it. */
async function note(id: string, values: { problem?: Problem; cognitoSub?: string }) {
  try {
    await db().update(invitations).set(values).where(and(
      eq(invitations.id, id),
      eq(invitations.status, "open"),
      // A later failure must not replace the account of a confirmed identity.
      values.problem === "local_failed" ? undefined : isNull(invitations.cognitoSub),
    ));
  } catch (error) {
    console.error("Could not record the invitation outcome", { code: postgresErrorCode(error) });
  }
}

/** Creates the local account for a `sub` this invitation obtained. */
async function complete(actorId: string, invitation: Invitation, sub: string): Promise<InvitationResult> {
  const { id, email, role, roleId } = invitation;
  const persist = () => db().transaction(async (tx): Promise<InvitationResult> => {
    // Serializes with discard and with other attempts: only an open invitation grants access.
    const [open] = await tx.select({ status: invitations.status }).from(invitations)
      .where(eq(invitations.id, id)).for("update");
    if (open?.status !== "open") return CLOSED;

    const matches = await tx
      .select({ id: users.id, sub: users.cognitoSub, isActive: users.isActive })
      .from(users)
      .where(sql`${users.cognitoSub} = ${sub} or lower(${users.email}) = ${email}`)
      .for("update");
    let userId: string;
    if (!matches.length) {
      [{ id: userId }] = await tx.insert(users).values({ cognitoSub: sub, email }).returning({ id: users.id });
    } else {
      // The person may have signed in already, which registers them without a role.
      const [user] = matches;
      if (matches.length > 1 || user.sub !== sub) return LOCAL_ACCOUNT;
      const assigned = await tx.select().from(userRoles).where(eq(userRoles.userId, user.id));
      if (!user.isActive || assigned.length) {
        return {
          status: "error",
          message: "La cuenta ya fue administrada (tiene rol o está inactiva). Revísala en Usuarios y descarta la invitación.",
        };
      }
      userId = user.id;
    }
    await tx.insert(userRoles).values({ userId, roleId });
    await tx.insert(auditLogs).values(audit(actorId, "admin.user_invited", "user", userId, { role, invitation: id }));
    await tx.update(invitations).set({ status: "completed", cognitoSub: sub, problem: null }).where(eq(invitations.id, id));
    return { status: "ok", message: `Invitación enviada a ${email}.` };
  });

  try {
    return await persist().catch((error: unknown) => {
      // PostgreSQL aborted the transaction, or a first login inserted the same account meanwhile.
      if (!["40001", "40P01", "23505"].includes(postgresErrorCode(error) ?? "")) throw error;
      return persist();
    });
  } catch (error) {
    console.error("Could not persist confirmed Cognito invitation", { code: postgresErrorCode(error) });
    await note(id, { problem: "local_failed" });
    return {
      status: "partial",
      message: "Cognito creó la cuenta, pero no se pudo confirmar el alta local. Reinténtala en Invitaciones sin confirmar.",
    };
  }
}

async function send(actorId: string, invitation: Invitation): Promise<InvitationResult> {
  let sub: string;
  try {
    sub = await inviteCognitoUser(invitation.email);
  } catch (error) {
    const name = (error as { name?: string }).name;
    const exists = name === "UsernameExistsException" || name === "AliasExistsException";
    if (!exists) console.error("Cognito did not confirm the invitation", error);
    await note(invitation.id, { problem: exists ? "already_exists" : "no_confirmation" });
    return {
      status: "partial",
      message: exists
        ? "Ese correo ya existe en Cognito y no se puede demostrar que lo creó esta invitación. No se concedió acceso."
        : "Cognito no confirmó la invitación: no se sabe si creó la cuenta. No se concedió acceso.",
    };
  }
  // Stored on its own, so the evidence survives if the local account cannot be written.
  await note(invitation.id, { cognitoSub: sub });
  return complete(actorId, invitation, sub);
}

export async function createInvitation(actorId: string, email: string, role: string): Promise<InvitationResult> {
  if (await hasLocalAccount(email)) return { status: "error", message: "Ese correo ya tiene una cuenta." };
  const [found] = await db().select({ id: roles.id }).from(roles).where(eq(roles.name, role));
  if (!found) throw new Error(`Unknown role ${role}`);

  let id: string;
  try {
    id = await db().transaction(async (tx) => {
      const [created] = await tx.insert(invitations)
        .values({ email, roleId: found.id, invitedBy: actorId })
        .returning({ id: invitations.id });
      await tx.insert(auditLogs).values(audit(actorId, "admin.invitation_requested", "invitation", created.id, { role }));
      return created.id;
    });
  } catch (error) {
    // At most one open invitation per email, also between concurrent requests.
    if (postgresErrorCode(error) !== "23505") throw error;
    return { status: "error", message: "Ese correo ya tiene una invitación sin confirmar. Reinténtala o descártala." };
  }
  return send(actorId, { id, email, role, roleId: found.id });
}

export async function retryInvitation(actorId: string, id: string): Promise<InvitationResult> {
  const stored = await db().transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: invitations.id,
        email: invitations.email,
        roleId: invitations.roleId,
        role: roles.name,
        status: invitations.status,
        cognitoSub: invitations.cognitoSub,
      })
      .from(invitations)
      .innerJoin(roles, eq(roles.id, invitations.roleId))
      .where(eq(invitations.id, id))
      .for("update", { of: invitations });
    if (row?.status !== "open") return null;
    await tx.insert(auditLogs).values(audit(actorId, "admin.invitation_retried", "invitation", id, { role: row.role }));
    return row;
  });
  if (!stored) return CLOSED;
  if (stored.cognitoSub) return complete(actorId, stored, stored.cognitoSub);
  // A second call could create another identity next to an account that is already registered.
  if (await hasLocalAccount(stored.email)) return LOCAL_ACCOUNT;
  // Succeeds only if Cognito has no such user, so a `sub` returned now is this invitation's.
  return send(actorId, stored);
}

/** Closes the invitation without touching Cognito or any account. */
export async function discardInvitation(actorId: string, id: string): Promise<InvitationResult> {
  return db().transaction(async (tx) => {
    const discarded = await tx.update(invitations)
      .set({ status: "discarded" })
      .where(and(eq(invitations.id, id), eq(invitations.status, "open")))
      .returning({ id: invitations.id });
    if (!discarded.length) return CLOSED;
    await tx.insert(auditLogs).values(audit(actorId, "admin.invitation_discarded", "invitation", id, {}));
    return { status: "ok", message: "Invitación descartada. La identidad en Cognito, si existe, no se eliminó." };
  });
}
