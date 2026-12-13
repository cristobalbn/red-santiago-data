"""Export dbt test results as data-quality records to the data lake.

Runs after `dbt build`. Joins target/run_results.json with target/manifest.json
to describe each test (dataset, column, rule, severity) and uploads one JSON
document per dbt invocation:

    s3://<lake>/ops/data_quality/run_date=<YYYY-MM-DD>/<invocation_id>.json

    uv run python scripts/export_dq.py [--dry-run] [--built-from-run <id>]

`built_from_run` (optional) is the id that triggered the rebuild: the sweep's run_id or,
for a forced rebuild, the Step Functions execution name. Older documents lack the field.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any

# dbt writes here; the Lambda image points DBT_TARGET_PATH at /tmp (read-only code dir).
TARGET = Path(os.environ.get("DBT_TARGET_PATH") or Path(__file__).resolve().parents[1] / "target")
DEFAULT_BUCKET = f"rsd-dev-datalake-{os.environ.get('AWS_ACCOUNT_ID', '000000000000')}"


def dataset_of(node: dict[str, Any], nodes: dict[str, Any], sources: dict[str, Any]) -> str:
    """Model/source the test is about: attached node for generic tests,
    first dependency for singular tests."""
    candidates = [node.get("attached_node"), *node.get("depends_on", {}).get("nodes", [])]
    for unique_id in filter(None, candidates):
        target = nodes.get(unique_id) or sources.get(unique_id)
        if target:
            return f"{target['schema']}.{target.get('alias') or target['name']}"
    return "unknown"


def build_records(run_results: dict[str, Any], manifest: dict[str, Any]) -> list[dict[str, Any]]:
    nodes, sources = manifest["nodes"], manifest.get("sources", {})
    records = []
    for result in run_results["results"]:
        unique_id = result["unique_id"]
        if not unique_id.startswith("test."):
            continue
        node = nodes[unique_id]
        metadata = node.get("test_metadata") or {}
        records.append(
            {
                "test_id": unique_id,
                "rule": metadata.get("name") or node["name"],
                "test_name": node["name"],
                "dataset": dataset_of(node, nodes, sources),
                "column": node.get("column_name"),
                "severity": node.get("config", {}).get("severity", "error").lower(),
                "status": result["status"],  # pass | warn | fail | error | skipped
                "failures": result.get("failures") or 0,
                "execution_seconds": round(result.get("execution_time") or 0, 3),
                "message": result.get("message"),
            }
        )
    return records


def build_document(
    run_results: dict[str, Any], manifest: dict[str, Any], built_from_run: str | None = None
) -> dict[str, Any]:
    metadata = run_results["metadata"]
    return {
        "invocation_id": metadata["invocation_id"],
        "generated_at": metadata["generated_at"],
        "dbt_version": metadata["dbt_version"],
        **({"built_from_run": built_from_run} if built_from_run else {}),
        "results": build_records(run_results, manifest),
    }


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--built-from-run")
    args = parser.parse_args(argv)

    run_results = json.loads((TARGET / "run_results.json").read_text(encoding="utf-8"))
    manifest = json.loads((TARGET / "manifest.json").read_text(encoding="utf-8"))
    invocation_id = run_results["metadata"]["invocation_id"]
    generated_at = run_results["metadata"]["generated_at"]
    document = build_document(run_results, manifest, args.built_from_run)
    key = f"ops/data_quality/run_date={generated_at[:10]}/{invocation_id}.json"

    if args.dry_run:
        print(json.dumps(document, indent=2, ensure_ascii=False)[:2000])
        return 0

    import boto3  # installed with dbt-athena

    bucket = os.environ.get("DATA_LAKE_BUCKET", DEFAULT_BUCKET)
    boto3.client("s3", region_name="us-east-2").put_object(
        Bucket=bucket,
        Key=key,
        Body=json.dumps(document, ensure_ascii=False).encode("utf-8"),
        ContentType="application/json",
    )
    print(f"exported {len(document['results'])} test results -> s3://{bucket}/{key}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
