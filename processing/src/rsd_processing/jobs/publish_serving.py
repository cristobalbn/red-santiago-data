"""Lambda: publish the serving layer (serving/network/*) after Gold is built.

Runs the queries from `rsd_processing.serving` in Athena, reads each result
from the CSV Athena writes to S3 (instead of paging GetQueryResults), builds
the JSON documents and uploads them. boto3 comes with the Lambda runtime.

Environment: DATA_LAKE_BUCKET, ATHENA_WORKGROUP, SILVER_DATABASE, GOLD_DATABASE.
"""

from __future__ import annotations

import csv
import gzip
import io
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any

from rsd_processing.serving import build, queries

TIMEOUT_S = 120
LISTING_KEY = "bronze/redcl/servicios/latest.json.gz"
META_KEY = "serving/network/meta.json"


def _run_query(athena: Any, s3: Any, sql: str, workgroup: str, bucket: str) -> list[dict]:
    query_id = athena.start_query_execution(
        QueryString=sql,
        WorkGroup=workgroup,
        ResultConfiguration={"OutputLocation": f"s3://{bucket}/athena-results/serving/"},
    )["QueryExecutionId"]
    deadline = time.monotonic() + TIMEOUT_S
    delay = 0.5
    while True:
        execution = athena.get_query_execution(QueryExecutionId=query_id)["QueryExecution"]
        state = execution["Status"]["State"]
        if state == "SUCCEEDED":
            break
        if state in ("FAILED", "CANCELLED"):
            reason = execution["Status"].get("StateChangeReason", state)
            raise RuntimeError(f"Athena query failed: {reason}")
        if time.monotonic() > deadline:
            athena.stop_query_execution(QueryExecutionId=query_id)
            raise TimeoutError("Athena query timed out")
        time.sleep(delay)
        delay = min(delay * 1.5, 3)
    location = execution["ResultConfiguration"]["OutputLocation"]
    key = location.split(f"s3://{bucket}/", 1)[1]
    body = s3.get_object(Bucket=bucket, Key=key)["Body"].read().decode("utf-8")
    return parse_athena_csv(body)


def parse_athena_csv(text: str) -> list[dict]:
    """Rows of an Athena result file. Empty values become None: the serving
    documents treat an empty string and SQL NULL the same way."""
    rows = list(csv.reader(io.StringIO(text)))
    if not rows:
        return []
    header = rows[0]
    return [
        {name: (value if value != "" else None) for name, value in zip(header, row, strict=False)}
        for row in rows[1:]
    ]


def listed_routes(s3: Any, bucket: str) -> set[str] | None:
    """Codes in red.cl's latest route listing (Bronze), or None if unavailable."""
    try:
        body = s3.get_object(Bucket=bucket, Key=LISTING_KEY)["Body"].read()
    except Exception:  # missing listing: do not flag anything as retired
        return None
    return set(json.loads(gzip.decompress(body)))


def previous_built_from_run(s3: Any, bucket: str) -> str | None:
    """builtFromRun of the meta.json already published, or None (absent or older document)."""
    try:
        body = s3.get_object(Bucket=bucket, Key=META_KEY)["Body"].read()
        return json.loads(gzip.decompress(body)).get("builtFromRun")
    except Exception:
        return None


def handler(event: dict, context: Any) -> dict:
    import boto3  # provided by the Lambda runtime

    bucket = os.environ["DATA_LAKE_BUCKET"]
    workgroup = os.environ["ATHENA_WORKGROUP"]
    athena = boto3.client("athena")
    s3 = boto3.client("s3")
    sql = queries(os.environ["SILVER_DATABASE"], os.environ["GOLD_DATABASE"])

    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = {
            name: pool.submit(_run_query, athena, s3, q, workgroup, bucket)
            for name, q in sql.items()
        }
        data = {name: future.result() for name, future in futures.items()}

    built_at = datetime.now(UTC).isoformat(timespec="seconds")
    # Without a rebuild (nothing changed, or Gold failed) the data still come from the
    # previous build, so keep its id instead of dropping it.
    built_from = (event or {}).get("builtFromRun") or previous_built_from_run(s3, bucket)
    documents = build(data, built_at, listed_routes(s3, bucket), built_from)

    def upload(item: tuple[str, Any]) -> None:
        key, value = item
        s3.put_object(
            Bucket=bucket,
            Key=key,
            # Stored compressed (stops.json is ~2 MB raw); the web inflates it.
            Body=gzip.compress(
                json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            ),
            ContentType="application/json",
            ContentEncoding="gzip",
            CacheControl="no-cache",
        )

    # meta.json last: readers treat it as the "publication complete" marker.
    meta_key = next(k for k in documents if k.endswith("/meta.json"))
    with ThreadPoolExecutor(max_workers=16) as pool:
        list(pool.map(upload, [(k, v) for k, v in documents.items() if k != meta_key]))
    upload((meta_key, documents[meta_key]))
    return {
        "documents": len(documents),
        "routes": documents[meta_key]["routes"],
        "stops": documents[meta_key]["stops"],
        "retired": documents[meta_key]["retired"],
    }
