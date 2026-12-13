/**
 * Transactional schema of the web application (PostgreSQL).
 * Only transactional app data lives here: identity mirror, access control and
 * the audit trail. Analytical data (runs, data quality, the bus network) is read
 * from the serving layer the daily pipeline publishes to S3 (decision 017).
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ------------------------------------------------------------------ access

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Cognito `sub`; identity is owned by Cognito, this row mirrors it. */
    cognitoSub: text("cognito_sub").notNull(),
    email: text("email").notNull(),
    displayName: text("display_name"),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    /** A session cookie is valid only while it carries this value (decision 025). */
    sessionVersion: integer("session_version").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("users_cognito_sub_uq").on(t.cognitoSub), uniqueIndex("users_email_uq").on(t.email)],
);

export const roles = pgTable("roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  description: text("description"),
  /** Permission codes, e.g. "pipelines:run". Kept in-row until a finer model is needed. */
  permissions: text("permissions")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  /** "analyst" marks an area created from Administration; null for the other roles (decision 026). */
  baseRole: text("base_role", { enum: ["analyst"] }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("roles_area_name_uq").on(sql`lower(${t.name})`).where(sql`${t.baseRole} is not null`),
  check("roles_base_role_ck", sql`${t.baseRole} = 'analyst'`),
  check("roles_area_not_admin_ck", sql`${t.baseRole} is null or not (${t.permissions} && array['admin:users', 'admin:audit'])`),
]);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] })],
);

/**
 * Intent to invite, written before Cognito is called (decision 024). It grants
 * nothing: access exists only once `users` and `user_roles` are written.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Lowercase. */
    email: text("email").notNull(),
    /** Null only in a closed invitation whose area was deleted. */
    roleId: uuid("role_id").references(() => roles.id, { onDelete: "set null" }),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    status: text("status", { enum: ["open", "completed", "discarded"] }).notNull().default("open"),
    /** Set only from the answer to this invitation's own AdminCreateUser call. */
    cognitoSub: text("cognito_sub"),
    /** Why it is still open; null while no outcome has been stored. */
    problem: text("problem", { enum: ["no_confirmation", "already_exists", "local_failed"] }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("invitations_open_email_uq").on(t.email).where(sql`${t.status} = 'open'`),
    check("invitations_open_role_ck", sql`${t.status} <> 'open' or ${t.roleId} is not null`),
  ],
);

// ------------------------------------------------------------------ assistant

/** One row per question: what was booked before calling the model and what it cost (decision 037). */
export const chatUsage = pgTable(
  "chat_usage",
  {
    requestId: uuid("request_id").primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    day: date("day").notNull(),
    reservedMicroUsd: integer("reserved_micro_usd").notNull(),
    costMicroUsd: integer("cost_micro_usd"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    createdAt: createdAt(),
  },
  (t) => [index("chat_usage_day_idx").on(t.day)],
);

// ------------------------------------------------------------------ audit

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    metadata: jsonb("metadata").notNull().default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_logs_occurred_idx").on(t.occurredAt.desc())],
);
