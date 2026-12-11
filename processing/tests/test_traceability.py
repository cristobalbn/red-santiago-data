"""The build id (`built_from_run`) in the dbt quality export and the publisher."""

import gzip
import io
import json
import sys
from pathlib import Path

import pytest

DBT_SCRIPTS = Path(__file__).resolve().parents[1] / "dbt" / "scripts"
sys.path.insert(0, str(DBT_SCRIPTS))

import export_dq  # noqa: E402

from rsd_processing.jobs.publish_serving import previous_built_from_run  # noqa: E402

RUN_RESULTS = {
    "metadata": {
        "invocation_id": "inv-1",
        "generated_at": "2026-12-10T08:00:00Z",
        "dbt_version": "1",
    },
    "results": [],
}
MANIFEST = {"nodes": {}}


def test_quality_document_includes_the_id_when_given():
    document = export_dq.build_document(RUN_RESULTS, MANIFEST, "run-1")
    assert document["built_from_run"] == "run-1"
    assert document["invocation_id"] == "inv-1"


def test_quality_document_without_id_keeps_the_old_shape():
    document = export_dq.build_document(RUN_RESULTS, MANIFEST)
    assert "built_from_run" not in document
    assert set(document) == {"invocation_id", "generated_at", "dbt_version", "results"}


def test_glue_job_accepts_the_id_and_runs_without_it():
    # Spark is not installed with the test dependencies (it comes with Glue).
    parse_args = pytest.importorskip("rsd_processing.jobs.bronze_to_silver").parse_args
    base = ["--source_path", "s", "--target_path", "t"]
    assert parse_args([*base, "--built_from_run", "run-1"]).built_from_run == "run-1"
    assert parse_args(base).built_from_run is None


class FakeS3:
    def __init__(self, meta):
        self.meta = meta

    def get_object(self, Bucket, Key):
        if self.meta is None:
            raise KeyError(Key)
        return {"Body": io.BytesIO(gzip.compress(json.dumps(self.meta).encode()))}


def test_previous_id_is_read_from_published_meta():
    assert previous_built_from_run(FakeS3({"builtFromRun": "run-1"}), "b") == "run-1"


def test_previous_id_is_none_for_old_or_missing_meta():
    assert previous_built_from_run(FakeS3({"builtAt": "x"}), "b") is None
    assert previous_built_from_run(FakeS3(None), "b") is None
