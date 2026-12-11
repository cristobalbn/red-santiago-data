"""Closing sweep runs and publishing their summary for the web.

The planner writes a run record with status "enqueued" and the fetcher writes
one result per route. Nothing marks the run as finished, so `finalize_runs`
does it: it derives the outcome from the results, rewrites the run record with
the final status and statistics, and publishes `serving/runs.json`, the file
the web reads (newest first). It is called by the orchestration after each
sweep; it is idempotent and cheap to call again.
"""

from __future__ import annotations

import json
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from .gate.gate import apply_gate, unbuilt_marker
from .storage import ObjectStore
from .sweep import RUNS_PREFIX

RESULTS_PREFIX = "ops/route_results"
SERVING_RUNS_KEY = "serving/runs.json"
STALE_AFTER = timedelta(hours=2)
TERMINAL = {"succeeded", "failed", "aborted"}
ERROR_STATUSES = ("contract_error", "fetch_error")
# Routes that could not be stored, shown with the reason (no_data is not an error).
UNSTORED_STATUSES = (*ERROR_STATUSES, "no_data")
SERVING_LIMIT = 90


@dataclass
class Derived:
    status: str
    stats: dict
    error: str | None


def derive_run(record: dict, results: list[dict], aborted: bool, now: datetime) -> Derived:
    """Outcome of a run from its record and route results (mirrors the web's former logic)."""
    counts = Counter(result.get("status") for result in results)
    enqueued = record.get("routes_enqueued", record["routes_listed"])
    failed = sorted(
        (
            {"code": r["code"], "status": r["status"], "detail": r.get("detail")}
            for r in results
            if r.get("status") in UNSTORED_STATUSES
        ),
        key=lambda r: r["code"],
    )
    stats = {
        "routesListed": record["routes_listed"],
        "routesEnqueued": enqueued,
        "routesProcessed": len(results),
        "new": counts["new"],
        "changed": counts["changed"],
        "unchanged": counts["unchanged"],
        "contractErrors": counts["contract_error"],
        "fetchErrors": counts["fetch_error"],
        "noData": counts["no_data"],
        "routesAdded": record.get("routes_added", []),
        "routesRemoved": record.get("routes_removed", []),
        "failedRoutes": failed,
    }
    if aborted:
        return Derived("aborted", stats, "Barrido detenido por fallos consecutivos de la API")
    if len(results) >= enqueued:
        errors = counts["contract_error"] + counts["fetch_error"]
        status = "failed" if errors and errors == len(results) else "succeeded"
        return Derived(status, stats, f"{errors} recorrido(s) con error" if errors else None)
    started = datetime.fromisoformat(record["started_at"])
    if now - started > STALE_AFTER:
        return Derived(
            "failed", stats, f"Incompleto: {len(results)} de {enqueued} recorridos procesados"
        )
    return Derived("running", stats, None)


def _previous_document(store: ObjectStore) -> dict:
    body = store.get(SERVING_RUNS_KEY)
    return json.loads(body) if body else {}


def record_build(
    store: ObjectStore, build_id: str, source: str, now: datetime | None = None
) -> dict:
    """Record in serving/runs.json which id the last Silver/Gold rebuild came from.

    `source` is "sweep" (build_id is the run_id of the sweep that triggered the rebuild)
    or "execution" (forced rebuild: build_id is the Step Functions execution name).
    `finalize_runs` keeps the field when it rewrites the file.
    """
    now = now or datetime.now(UTC)
    build = {"id": build_id, "source": source, "builtAt": now.isoformat(timespec="seconds")}
    document = {**_previous_document(store), "lastBuild": build}
    store.put(SERVING_RUNS_KEY, json.dumps(document).encode())
    return build


def _trigger(record: dict) -> str:
    if record.get("trigger"):
        return record["trigger"]
    enqueued = record.get("routes_enqueued")
    return "manual" if enqueued is not None and enqueued < record["routes_listed"] else "schedule"


def finalize_runs(
    store: ObjectStore,
    now: datetime | None = None,
    notify: Callable[[list[str]], None] | None = None,
) -> dict:
    """Close finished runs, publish serving/runs.json and report on the newest run."""
    now = now or datetime.now(UTC)
    runs: list[dict] = []
    records = []
    for key, _ in store.list(f"{RUNS_PREFIX}/"):
        body = store.get(key) if key.endswith(".json") else None
        if body is not None:
            records.append((key, json.loads(body)))
    notices: list[str] = []
    # Oldest first: a later run's candidates replace the earlier ones.
    for key, record in sorted(records, key=lambda entry: entry[1]["started_at"]):
        if record.get("status") not in TERMINAL:
            day = record.get("fetched_date") or record["started_at"][:10]
            objects = store.list(f"{RESULTS_PREFIX}/run_date={day}/run_id={record['run_id']}/")
            aborted = any(k.endswith("/_ABORTED") for k, _ in objects)
            results = [json.loads(store.get(k) or b"{}") for k, _ in objects if k.endswith(".json")]
            derived = derive_run(record, results, aborted, now)
            record = {
                **record,
                "status": derived.status,
                "stats": derived.stats,
                "error": derived.error,
            }
            if derived.status in TERMINAL:
                if "fetched_date" in record:
                    outcome = apply_gate(store, record, results, now)
                    derived.stats.update(published=outcome.published, held=outcome.held)
                    notices += outcome.notices
                # The run ended when its last route result was written.
                last_write = max((modified for _, modified in objects), default=now)
                record["finished_at"] = last_write.isoformat(timespec="seconds")
                store.put(key, json.dumps(record).encode())
        runs.append(record)

    runs.sort(key=lambda r: r["started_at"], reverse=True)
    serving = [
        {
            "id": r["run_id"],
            "pipeline": r.get("pipeline", "redcl_daily_sweep"),
            "status": r["status"] if r["status"] != "enqueued" else "running",
            "trigger": _trigger(r),
            "scope": r.get("scope")
            or ("partial" if r.get("routes_enqueued", 0) < r.get("routes_listed", 0) else "full"),
            "startedAt": r["started_at"],
            "finishedAt": r.get("finished_at"),
            "stats": r.get("stats", {}),
            "error": r.get("error"),
        }
        for r in runs[:SERVING_LIMIT]
    ]
    document = {"generatedAt": now.isoformat(timespec="seconds"), "runs": serving}
    if last_build := _previous_document(store).get("lastBuild"):  # absent until a traced rebuild
        document["lastBuild"] = last_build
    store.put(SERVING_RUNS_KEY, json.dumps(document).encode())

    if notices and notify:
        notify(notices)

    latest = serving[0] if serving else None
    return {
        "runId": latest["id"] if latest else None,
        "status": latest["status"] if latest else None,
        "done": latest is None or latest["status"] in TERMINAL,
        # Anything published and not built yet, by this run or an earlier one.
        "changed": int(bool(marker := unbuilt_marker(store))),
        "marker": marker,
        "runs": len(serving),
    }
