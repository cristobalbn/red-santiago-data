"""Lambda entry point: build Gold with dbt and publish the data-quality results.

Runs inside the container image built from this folder (see Dockerfile). The
code directory is read-only, so dbt writes its target/ and logs/ under /tmp.
Credentials come from the function's role (default AWS chain).
"""

from __future__ import annotations

import multiprocessing.context
import os
import sys
import threading
from pathlib import Path

PROJECT = Path(__file__).resolve().parent
os.environ.setdefault("DBT_TARGET_PATH", "/tmp/dbt/target")
os.environ.setdefault("DBT_LOG_PATH", "/tmp/dbt/logs")
os.environ.setdefault("DBT_SEND_ANONYMOUS_USAGE_STATS", "false")

# Lambda has no /dev/shm, so multiprocessing locks (SemLock) cannot be created.
# dbt runs models in threads and only uses these locks to guard shared state, so
# thread locks are equivalent here.
multiprocessing.context.BaseContext.Lock = lambda self: threading.Lock()  # type: ignore[method-assign]
multiprocessing.context.BaseContext.RLock = lambda self: threading.RLock()  # type: ignore[method-assign]


def handler(event: dict, context: object) -> dict:
    from dbt.cli.main import dbtRunner

    sys.path.insert(0, str(PROJECT / "scripts"))
    import export_dq

    result = dbtRunner().invoke(
        ["build", "--project-dir", str(PROJECT), "--profiles-dir", str(PROJECT)]
    )
    # Quality results are published even when tests fail (that is when they matter
    # most), as long as dbt got far enough to write them.
    exported = False
    if (Path(os.environ["DBT_TARGET_PATH"]) / "run_results.json").exists():
        built_from = event.get("builtFromRun") if isinstance(event, dict) else None
        exported = export_dq.main(["--built-from-run", built_from] if built_from else []) == 0
    if not result.success:
        raise RuntimeError(f"dbt build failed: {result.exception or 'see test results'}")
    return {"success": True, "exported": exported}
