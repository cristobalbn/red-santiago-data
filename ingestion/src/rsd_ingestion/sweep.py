"""Daily sweep: fetch every route, keep only what changed, record the run.

`process_route` is the unit of work the AWS fetcher Lambda will run per SQS
message; `run_sweep` chains everything for local runs and tests.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterable
from dataclasses import asdict, dataclass, field
from datetime import UTC, date, datetime
from enum import StrEnum

from . import bronze
from .canonical import content_hash
from .gate import board
from .gate.gate import SERVICES_PREFIX, apply_gate
from .redcl import CircuitOpenError, ContractError, RedClClient, RedClError
from .redcl.contracts import validate_route, validate_route_codes
from .storage import ObjectStore

RUNS_PREFIX = "ops/pipeline_runs"


class RouteStatus(StrEnum):
    NEW = "new"
    CHANGED = "changed"
    UNCHANGED = "unchanged"
    CONTRACT_ERROR = "contract_error"
    # Listed by red.cl but published empty (e.g. F25): not an error, nothing to store.
    NO_DATA = "no_data"
    FETCH_ERROR = "fetch_error"


@dataclass
class RouteResult:
    code: str
    status: RouteStatus
    detail: str | None = None
    # Content hash of the candidate left for the quarantine gate.
    hash: str | None = None


@dataclass
class SweepReport:
    run_id: str
    pipeline: str
    started_at: str
    finished_at: str | None = None
    status: str = "running"
    routes_listed: int = 0
    routes_added: list[str] = field(default_factory=list)
    routes_removed: list[str] = field(default_factory=list)
    results: list[RouteResult] = field(default_factory=list)
    error: str | None = None
    published: int = 0
    held: int = 0

    def counts(self) -> dict[str, int]:
        totals = {status.value: 0 for status in RouteStatus}
        for result in self.results:
            totals[result.status.value] += 1
        return totals

    def to_json(self) -> bytes:
        data = asdict(self) | {"counts": self.counts()}
        return json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def process_route(client: RedClClient, store: ObjectStore, code: str) -> RouteResult:
    """Fetch one route and, if it differs from what is published, leave it as a
    candidate for the quarantine gate. Re-raises CircuitOpenError."""
    try:
        payload = client.get_route(code)
    except CircuitOpenError:
        raise
    except RedClError as error:
        return RouteResult(code, RouteStatus.FETCH_ERROR, str(error))

    if payload == {}:
        return RouteResult(
            code, RouteStatus.NO_DATA, "red.cl lista el recorrido pero lo publica vacío"
        )

    digest = content_hash(payload)
    published = store.get_metadata(f"{bronze.route_prefix(code)}/latest.json.gz")
    if published is not None and published.get(bronze.HASH_KEY) == digest:
        return RouteResult(code, RouteStatus.UNCHANGED)

    board.save_candidate(store, code, digest, payload)
    try:
        validate_route(payload)
    except ContractError as error:
        return RouteResult(code, RouteStatus.CONTRACT_ERROR, str(error), digest)
    status = RouteStatus.NEW if published is None else RouteStatus.CHANGED
    return RouteResult(code, status, hash=digest)


def stage_listing(store: ObjectStore, codes: list[str]) -> dict | None:
    """Leave a changed route list as a candidate for the gate."""
    if bronze.read_latest(store, SERVICES_PREFIX) == codes:
        return None
    digest = content_hash(codes)
    board.save_candidate(store, board.LISTING, digest, codes)
    return {"hash": digest}


def run_sweep(
    client: RedClClient,
    store: ObjectStore,
    fetched: date,
    only: Iterable[str] | None = None,
    limit: int | None = None,
) -> SweepReport:
    """Run a sweep. `only`/`limit` restrict the routes fetched (for local trials);
    added/removed detection always uses the full route list."""
    report = SweepReport(run_id=str(uuid.uuid4()), pipeline="redcl_daily_sweep", started_at=_now())
    try:
        codes = validate_route_codes(client.list_route_codes())
        report.routes_listed = len(codes)

        previous = bronze.read_latest(store, SERVICES_PREFIX)
        if previous is not None:
            report.routes_added = sorted(set(codes) - set(previous))
            report.routes_removed = sorted(set(previous) - set(codes))
        listing = stage_listing(store, codes)

        wanted = set(only) if only is not None else None
        selected = [c for c in codes if wanted is None or c in wanted]
        for code in selected[:limit]:
            report.results.append(process_route(client, store, code))
        run = {
            "run_id": report.run_id,
            "fetched_date": fetched.isoformat(),
            "scope": "full" if only is None and limit is None else "partial",
            "routes_listed": report.routes_listed,
            "routes_removed": report.routes_removed,
            "listing": listing,
        }
        results = [asdict(result) for result in report.results]
        outcome = apply_gate(store, run, results, datetime.now(UTC))
        report.published, report.held = outcome.published, outcome.held
        report.status = "succeeded"
    except CircuitOpenError as error:
        report.status, report.error = "aborted", str(error)
    except (RedClError, ContractError) as error:
        report.status, report.error = "failed", str(error)
    finally:
        report.finished_at = _now()
        store.put(
            f"{RUNS_PREFIX}/run_date={fetched.isoformat()}/{report.run_id}.json", report.to_json()
        )
    return report
