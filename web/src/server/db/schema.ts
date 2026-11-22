/**
 * Transactional schema of the web application (PostgreSQL).
 * Analytical data lives in S3/Athena; this database only holds app metadata:
 * identity mirror, access control, sources, pipelines, runs, quality results
 * and audit trail.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  jsonb,
  pgEnum,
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

export const runStatus = pgEnum("run_status", [
  "pending",
  "running",
  "succeeded",
  "failed",
  "aborted",
]);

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
  createdAt: createdAt(),
});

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

// ------------------------------------------------------------------ data platform

export const dataSources = pgTable("data_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  baseUrl: text("base_url"),
  config: jsonb("config").notNull().default({}),
  isEnabled: boolean("is_enabled").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const pipelines = pgTable("pipelines", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  dataSourceId: uuid("data_source_id").references(() => dataSources.id, { onDelete: "set null" }),
  schedule: text("schedule"),
  isEnabled: boolean("is_enabled").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const pipelineRuns = pgTable(
  "pipeline_runs",
  {
    /** Same id the pipeline writes to s3://.../ops/pipeline_runs (idempotent import). */
    id: uuid("id").primaryKey(),
    pipelineId: uuid("pipeline_id")
      .notNull()
      .references(() => pipelines.id, { onDelete: "cascade" }),
    status: runStatus("status").notNull(),
    trigger: text("trigger").notNull().default("schedule"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    stats: jsonb("stats").notNull().default({}),
    error: text("error"),
    importedAt: createdAt(),
  },
  (t) => [index("pipeline_runs_pipeline_started_idx").on(t.pipelineId, t.startedAt.desc())],
);

export const pipelineTasks = pgTable(
  "pipeline_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => pipelineRuns.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    status: runStatus("status").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    detail: text("detail"),
  },
  (t) => [index("pipeline_tasks_run_idx").on(t.runId)],
);

/** One row per data-quality test per dbt invocation (imported from s3://.../ops/data_quality). */
export const dataQualityResults = pgTable(
  "data_quality_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invocationId: text("invocation_id").notNull(),
    testId: text("test_id").notNull(),
    rule: text("rule").notNull(),
    testName: text("test_name").notNull(),
    dataset: text("dataset").notNull(),
    columnName: text("column_name"),
    severity: text("severity").notNull(),
    /** dbt status: pass | warn | fail | error | skipped. */
    status: text("status").notNull(),
    passed: boolean("passed").notNull(),
    failingRows: bigint("failing_rows", { mode: "number" }).notNull().default(0),
    message: text("message"),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("dq_results_invocation_test_uq").on(t.invocationId, t.testId),
    index("dq_results_checked_idx").on(t.checkedAt.desc()),
  ],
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
