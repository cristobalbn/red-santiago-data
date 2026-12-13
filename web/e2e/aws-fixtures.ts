import { createServer } from "node:http";
import { gzipSync } from "node:zlib";

import { awsUrl, testEnv } from "./environment";
import { servingFiles } from "./network-fixtures";
import { operatorFiles, operatorResponse, resetOperator } from "./operator-fixtures";

const table = {
  Name: "dim_route",
  Description: "catalog_fixture_dataset_description",
  StorageDescriptor: { Columns: [{ Name: "route_code", Type: "string" }], Location: "s3://browser-fixtures/gold/dim_route/" },
};
const qualityKey = "ops/data_quality/fixture.json";
const qualityDocument = {
  invocation_id: "fixture",
  built_from_run: "daily-fixture",
  generated_at: "2026-11-22T07:35:00Z",
  results: [{
    test_id: "fixture.rule",
    rule: "quality_fixture_private_rule",
    test_name: "fixture",
    dataset: table.Name,
    column: "route_code",
    severity: "error",
    status: "pass",
    failures: 0,
  }],
};
const jsonResponses = new Map<string, unknown>([
  ["DescribeAlarms", { MetricAlarms: [{
    AlarmName: "rsd-dev-routes-dlq-not-empty",
    StateValue: "ALARM",
    StateReason: "La cola de mensajes fallidos supera el umbral.",
    StateTransitionedTimestamp: Date.parse("2026-11-22T07:30:00Z") / 1000,
  }] }],
  ["GetJobRuns", { JobRuns: [] }],
  ["GetTable", { Table: table }],
  ["GetQueueUrl", { QueueUrl: `${awsUrl}/queue` }],
  ["GetQueueAttributes", { Attributes: { ApproximateNumberOfMessages: "0" } }],
  ["StartQueryExecution", { QueryExecutionId: "fixture-query" }],
  ["GetQueryExecution", { QueryExecution: { Status: { State: "SUCCEEDED" }, Statistics: { DataScannedInBytes: 1024 } } }],
  // TOTP enrollment: a key is issued and no code matches it.
  ["AssociateSoftwareToken", { SecretCode: "JBSWY3DPEHPK3PXP" }],
  ["VerifySoftwareToken", { Status: "ERROR" }],
  ["GetQueryResults", { ResultSet: {
    ResultSetMetadata: { ColumnInfo: [{ Name: "operador", Type: "varchar" }] },
    Rows: [{ Data: [{ VarCharValue: "operador" }] }, { Data: [{ VarCharValue: "Redbus Urbano" }] }],
  } }],
]);

const bucketPath = `/${testEnv.DATA_LAKE_BUCKET}`;
const address = new URL(awsUrl);
function athenaAction(method = "", pathname: string) {
  const match = /^\/query-executions(\/[^/]+)?(\/results|\/stop)?$/.exec(pathname);
  if (!match) return "";
  if (!match[1]) return method === "POST" ? "StartQueryExecution" : "";
  if (match[2] === "/results") return "GetQueryResults";
  return match[2] === "/stop" ? "StopQueryExecution" : "GetQueryExecution";
}

createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url ?? "/", awsUrl);
  if (pathname === "/health") {
    res.end("ok");
    return;
  }
  if (req.method === "POST" && pathname === "/reset-operator") {
    resetOperator();
    res.end("ok");
    return;
  }
  if (req.method === "POST" && pathname === "/2015-03-31/functions/fixture-operator/invocations") {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks).toString());
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(operatorResponse(request)));
    return;
  }
  if ((pathname === bucketPath || pathname === `${bucketPath}/`) && searchParams.get("list-type") === "2") {
    const contents = searchParams.get("prefix") === "ops/data_quality/" ? `<Contents><Key>${qualityKey}</Key></Contents>` : "";
    res.writeHead(200, { "content-type": "application/xml" });
    res.end(`<ListBucketResult><IsTruncated>false</IsTruncated>${contents}</ListBucketResult>`);
    return;
  }
  if (pathname.startsWith(`${bucketPath}/`)) {
    const key = pathname.slice(bucketPath.length + 1);
    if (key === qualityKey) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(qualityDocument));
      return;
    }
    const object = servingFiles.get(key) ?? operatorFiles.get(key);
    if (object) {
      res.writeHead(200, { "content-type": "application/json", "content-encoding": "gzip", etag: '"fixture"' });
      res.end(gzipSync(JSON.stringify(object)));
    } else {
      res.writeHead(404, { "content-type": "application/xml" });
      res.end("<Error><Code>NoSuchKey</Code></Error>");
    }
    return;
  }
  // Bedrock Converse: the first call (with tools) picks one, the second writes the answer.
  if (req.method === "POST" && pathname.startsWith("/model/") && pathname.endsWith("/converse")) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks).toString());
    const content = request.toolConfig
      ? [{ toolUse: { toolUseId: "fixture", name: "calidad_datos", input: {} } }]
      : [{ text: request.messages[0].content[0].text.includes("Preguntas anteriores")
        ? "Sigo desde la pregunta anterior."
        : "Hay reglas de calidad evaluadas. <img src=x>" }];
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      output: { message: { role: "assistant", content } },
      stopReason: request.toolConfig ? "tool_use" : "end_turn",
      usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
    }));
    return;
  }
  // Most clients name the operation in x-amz-target; Athena now names it with the method and path.
  const action = String(req.headers["x-amz-target"] ?? "").split(".").at(-1) || athenaAction(req.method, pathname);
  let response = jsonResponses.get(action);
  if (action === "GetTables") {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const { DatabaseName } = JSON.parse(Buffer.concat(chunks).toString());
    response = { TableList: DatabaseName === "rsd_dev_gold" ? [table] : [] };
  }
  res.writeHead(response ? 200 : 400, { "content-type": "application/x-amz-json-1.1" });
  res.end(JSON.stringify(response ?? { message: `Missing fixture for ${action || pathname}` }));
}).listen(Number(address.port), address.hostname);
