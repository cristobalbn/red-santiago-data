import "server-only";

import {
  AthenaClient,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  StartQueryExecutionCommand,
  StopQueryExecutionCommand,
} from "@aws-sdk/client-athena";

import { env } from "@/server/env";

const WORKGROUP = "rsd-dev";
const DEFAULT_DATABASE = "rsd_dev_gold";
const TIMEOUT_MS = 60_000;

let client: AthenaClient | undefined;

function athena(): AthenaClient {
  client ??= new AthenaClient({ region: env().AWS_REGION });
  return client;
}

export type QueryResult = {
  columns: { name: string; type: string }[];
  rows: (string | null)[][];
  bytesScanned: number;
  executionMs: number;
  queryId: string;
  /** True when the query returned more rows than were read back. */
  truncated: boolean;
};

export class AthenaQueryError extends Error {}

/** Athena puts ARNs and the account id in its reasons; the reader needs neither. */
export function redactReason(reason: string): string {
  return reason.replace(/arn:aws[\w-]*:[^\s"',)\]]+/g, "(recurso AWS)").replace(/(?<!\d)\d{12}(?!\d)/g, "(cuenta)");
}

async function startQuery(sql: string): Promise<string> {
  const { QueryExecutionId: queryId } = await athena().send(
    new StartQueryExecutionCommand({
      QueryString: sql,
      WorkGroup: WORKGROUP,
      QueryExecutionContext: { Catalog: "AwsDataCatalog", Database: DEFAULT_DATABASE },
      ResultConfiguration: { OutputLocation: `s3://${env().DATA_LAKE_BUCKET}/athena-results/web/` },
    }),
  );
  if (!queryId) throw new AthenaQueryError("Athena no devolvió un id de consulta.");
  return queryId;
}

/** Polls until the query succeeds; cancels it after the timeout. */
async function waitForQuery(queryId: string) {
  const deadline = Date.now() + TIMEOUT_MS;
  let delay = 300;
  for (;;) {
    const { QueryExecution: execution } = await athena().send(
      new GetQueryExecutionCommand({ QueryExecutionId: queryId }),
    );
    const state = execution?.Status?.State;
    if (state === "SUCCEEDED") return execution;
    if (state === "FAILED" || state === "CANCELLED") {
      const reason = execution?.Status?.StateChangeReason;
      throw new AthenaQueryError(reason ? redactReason(reason) : `La consulta terminó en estado ${state}.`);
    }
    if (Date.now() > deadline) {
      await athena().send(new StopQueryExecutionCommand({ QueryExecutionId: queryId }));
      throw new AthenaQueryError("La consulta superó el tiempo máximo (60 s) y se canceló.");
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay * 1.5, 2000);
  }
}

/** Runs a query in the project workgroup and reads back at most `maxRows` rows. */
export async function runQuery(sql: string, maxRows: number): Promise<QueryResult> {
  const queryId = await startQuery(sql);
  const execution = await waitForQuery(queryId);
  const results = await athena().send(
    new GetQueryResultsCommand({ QueryExecutionId: queryId, MaxResults: Math.min(maxRows + 1, 1000) }),
  );
  const columns = (results.ResultSet?.ResultSetMetadata?.ColumnInfo ?? []).map((c) => ({
    name: c.Name ?? "",
    type: c.Type ?? "",
  }));
  // The first row of a SELECT result holds the column headers.
  const data = (results.ResultSet?.Rows ?? []).slice(1);
  const rows = data.slice(0, maxRows).map((row) => (row.Data ?? []).map((cell) => cell.VarCharValue ?? null));
  return {
    columns,
    rows,
    bytesScanned: execution?.Statistics?.DataScannedInBytes ?? 0,
    executionMs: execution?.Statistics?.EngineExecutionTimeInMillis ?? 0,
    queryId,
    truncated: data.length > maxRows || Boolean(results.NextToken),
  };
}
