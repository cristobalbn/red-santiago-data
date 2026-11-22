import { createServer } from "node:http";
import { gzipSync } from "node:zlib";

import { awsUrl, testEnv } from "./environment";
import { servingFiles } from "./network-fixtures";

const table = {
  Name: "dim_route",
  StorageDescriptor: { Columns: [{ Name: "route_code", Type: "string" }], Location: "s3://browser-fixtures/gold/dim_route/" },
};
const jsonResponses = new Map<string, unknown>([
  ["GetJobRuns", { JobRuns: [] }],
  ["GetTable", { Table: table }],
  ["GetQueueUrl", { QueueUrl: `${awsUrl}/queue` }],
  ["GetQueueAttributes", { Attributes: { ApproximateNumberOfMessages: "0" } }],
  ["StartQueryExecution", { QueryExecutionId: "fixture-query" }],
  ["GetQueryExecution", { QueryExecution: { Status: { State: "SUCCEEDED" }, Statistics: { DataScannedInBytes: 1024 } } }],
  ["GetQueryResults", { ResultSet: {
    ResultSetMetadata: { ColumnInfo: [{ Name: "operador", Type: "varchar" }] },
    Rows: [{ Data: [{ VarCharValue: "operador" }] }, { Data: [{ VarCharValue: "Redbus Urbano" }] }],
  } }],
]);

const bucketPath = `/${testEnv.DATA_LAKE_BUCKET}`;
const address = new URL(awsUrl);
createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url ?? "/", awsUrl);
  if (pathname === "/health") {
    res.end("ok");
    return;
  }
  if ((pathname === bucketPath || pathname === `${bucketPath}/`) && searchParams.get("list-type") === "2") {
    res.writeHead(200, { "content-type": "application/xml" });
    res.end("<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>");
    return;
  }
  if (pathname.startsWith(`${bucketPath}/`)) {
    const key = pathname.slice(bucketPath.length + 1);
    const object = servingFiles.get(key);
    if (object) {
      res.writeHead(200, { "content-type": "application/json", "content-encoding": "gzip", etag: '"fixture"' });
      res.end(gzipSync(JSON.stringify(object)));
    } else {
      res.writeHead(404, { "content-type": "application/xml" });
      res.end("<Error><Code>NoSuchKey</Code></Error>");
    }
    return;
  }
  const action = String(req.headers["x-amz-target"] ?? "").split(".").at(-1) ?? "";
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
