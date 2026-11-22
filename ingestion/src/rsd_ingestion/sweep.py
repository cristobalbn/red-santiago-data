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
from .redcl import CircuitOpenError, ContractError, RedClClient, RedClError
from .redcl.contracts import validate_route, validate_route_codes
from .storage import ObjectStore

SERVICES_PREFIX = f"{bronze.PREFIX}/servicios"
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


def process_route(client: RedClClient, store: ObjectStore, code: str, fetched: date) -> RouteResult:
    """Fetch one route and store it if it changed. Re-raises CircuitOpenError."""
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

    try:
        validate_route(payload)
    except ContractError as error:
        bronze.quarantine(store, "recorrido", code, payload, fetched)
        return RouteResult(code, RouteStatus.CONTRACT_ERROR, str(error))

    prefix = bronze.route_prefix(code)
    existed = store.get_metadata(f"{prefix}/latest.json.gz") is not None
    written = bronze.write_if_changed(store, prefix, code, payload, fetched)
    if not written.changed:
        return RouteResult(code, RouteStatus.UNCHANGED)
    return RouteResult(code, RouteStatus.CHANGED if existed else RouteStatus.NEW)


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
        bronze.write_if_changed(store, SERVICES_PREFIX, "servicios", codes, fetched)

        wanted = set(only) if only is not None else None
        selected = [c for c in codes if wanted is None or c in wanted]
        for code in selected[:limit]:
            report.results.append(process_route(client, store, code, fetched))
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
