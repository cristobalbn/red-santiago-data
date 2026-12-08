"""The single door the web has into the pipeline (decision 032).

It launches loads and applies review decisions, one at a time. The web checks
who may call it and keeps the audit trail; this Lambda enforces what must hold
whoever calls: one change at a time, load limits and the reviewed revision.
Contract: documentation/architecture/quarantine-contract.md.
"""

from __future__ import annotations

import json
import os
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol
from zoneinfo import ZoneInfo

from . import bronze
from .gate.gate import SERVICES_PREFIX, DecisionError, decide
from .runs import SERVING_RUNS_KEY
from .storage import ObjectStore, S3Store

LOADS_KEY = "serving/loads.json"
LOCK_KEY = "ops/loads/lock"
LOCK_TTL = timedelta(minutes=5)
FULL_COOLDOWN = timedelta(hours=12)
MAX_CODES = 20
SANTIAGO = ZoneInfo("America/Santiago")
LOADS_LIMIT = 50
_CODE = re.compile(r"[A-Za-z0-9]{1,8}")


class Pipeline(Protocol):
    def busy(self) -> bool:
        """A sweep or a rebuild is in progress."""

    def plan(self, codes: list[str] | None) -> dict:
        """Enqueue a sweep and return its run record."""

    def rebuild(self, force: bool) -> None:
        """Start the orchestration (close the run, Silver, Gold, publish)."""


class Refused(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _read(store: ObjectStore, key: str, default: dict) -> dict:
    body = store.get(key)
    return default if body is None else json.loads(body)


def next_full_at(store: ObjectStore, now: datetime) -> datetime | None:
    """When another full load is allowed (None: now)."""
    started = [
        load["requestedAt"]
        for load in _read(store, LOADS_KEY, {"loads": []})["loads"]
        if load["type"] == "full"
    ]
    started += [
        run["startedAt"]
        for run in _read(store, SERVING_RUNS_KEY, {"runs": []})["runs"]
        if run.get("scope") == "full"
    ]
    if not started:
        return None
    allowed = max(datetime.fromisoformat(value) for value in started) + FULL_COOLDOWN
    return allowed if allowed > now else None


def _text(event: dict, key: str, low: int, high: int, message: str) -> str:
    value = event.get(key)
    value = value.strip() if isinstance(value, str) else ""
    if not low <= len(value) <= high:
        raise Refused("invalid", message)
    return value


def _codes(store: ObjectStore, value: Any) -> list[str]:
    valid = isinstance(value, list) and all(
        isinstance(code, str) and _CODE.fullmatch(code) for code in value
    )
    codes = sorted(set(value)) if valid else []
    if not 1 <= len(codes) <= MAX_CODES:
        raise Refused("invalid", f"Indica entre 1 y {MAX_CODES} códigos de recorrido.")
    listed = bronze.read_latest(store, SERVICES_PREFIX)
    if listed is not None and (unknown := sorted(set(codes) - set(listed))):
        raise Refused("invalid", f"red.cl no publica: {', '.join(unknown)}.")
    return codes


def _load(store: ObjectStore, pipeline: Pipeline, event: dict, now: datetime) -> dict:
    kind = event.get("type")
    if kind not in ("routes", "full", "reprocess"):
        raise Refused("invalid", "Tipo de carga desconocido.")
    reason = _text(event, "reason", 5, 500, "El motivo debe tener entre 5 y 500 caracteres.")
    actor = _text(event, "actor", 1, 320, "Falta quién pide la carga.")
    codes = _codes(store, event.get("codes")) if kind == "routes" else []
    if kind == "full" and (allowed := next_full_at(store, now)):
        since = allowed.astimezone(SANTIAGO).strftime("%d-%m a las %H:%M")
        raise Refused(
            "cooldown",
            f"La próxima recarga completa se permite desde el {since} (hora de Santiago).",
        )

    run_id = None
    if kind != "reprocess":
        run_id = pipeline.plan(codes or None)["run_id"]
    load = {
        "id": str(uuid.uuid4()),
        "type": kind,
        "codes": codes,
        "reason": reason,
        "actor": actor,
        "requestedAt": now.isoformat(timespec="seconds"),
        "runId": run_id,
    }
    loads = [load, *_read(store, LOADS_KEY, {"loads": []})["loads"]][:LOADS_LIMIT]
    document = {"updatedAt": load["requestedAt"], "loads": loads}
    store.put(LOADS_KEY, json.dumps(document, ensure_ascii=False).encode("utf-8"))
    pipeline.rebuild(force=kind == "reprocess")
    return {"ok": True, "loadId": load["id"], "runId": run_id}


def _decide(store: ObjectStore, pipeline: Pipeline, event: dict, now: datetime) -> dict:
    decision = event.get("decision")
    if decision not in ("approve", "reject"):
        raise Refused("invalid", "Decisión desconocida.")
    published = decide(
        store,
        _text(event, "caseId", 1, 80, "Falta el caso."),
        _text(event, "revision", 1, 40, "Falta la revisión."),
        decision,
        _text(event, "reason", 5, 500, "El motivo debe tener entre 5 y 500 caracteres."),
        _text(event, "actor", 1, 320, "Falta quién decide."),
        now,
    )
    rebuilt = False
    if published:
        try:
            pipeline.rebuild(force=True)
            rebuilt = True
        except Exception as error:  # the decision stands; the web says what is missing
            print(f"rebuild not started: {error}")
    return {"ok": True, "published": published, "rebuildStarted": rebuilt}


def _locked(store: ObjectStore, now: datetime) -> bool:
    """Take the lock; False when another request holds it."""
    stamp = now.isoformat().encode()
    if store.put_if_absent(LOCK_KEY, stamp):
        return True
    held = store.get(LOCK_KEY)
    if held is not None and now - datetime.fromisoformat(held.decode()) < LOCK_TTL:
        return False
    # Left behind by a request that died: only one can claim that stale stamp.
    claim = f"{LOCK_KEY}.taken-{held.decode() if held else 'free'}".replace(":", "")
    if held is None or not store.put_if_absent(claim, stamp):
        return False
    store.put(LOCK_KEY, stamp)
    return True


def handle(store: ObjectStore, pipeline: Pipeline, event: dict, now: datetime) -> dict:
    action = event.get("action")
    if action == "status":
        allowed = next_full_at(store, now)
        return {
            "ok": True,
            "busy": pipeline.busy(),
            "nextFullAt": allowed.isoformat(timespec="seconds") if allowed else None,
        }
    handlers = {"load": _load, "decide": _decide}
    if action not in handlers:
        return {"ok": False, "code": "invalid", "message": "Acción desconocida."}
    busy = {
        "ok": False,
        "code": "busy",
        "message": "Hay una carga en curso. Inténtalo al terminar.",
    }
    if not _locked(store, now):
        return busy
    try:
        if pipeline.busy():
            return busy
        return handlers[action](store, pipeline, event, now)
    except (Refused, DecisionError) as error:
        return {"ok": False, "code": error.code, "message": str(error)}
    finally:
        store.delete(LOCK_KEY)


class AwsPipeline:
    def __init__(self, sfn: Any, sqs: Any, lambdas: Any) -> None:
        self.sfn, self.sqs, self.lambdas = sfn, sqs, lambdas

    def busy(self) -> bool:
        running = self.sfn.list_executions(
            stateMachineArn=os.environ["STATE_MACHINE_ARN"], statusFilter="RUNNING", maxResults=1
        )
        if running["executions"]:
            return True
        queued = self.sqs.get_queue_attributes(
            QueueUrl=os.environ["QUEUE_URL"],
            AttributeNames=[
                "ApproximateNumberOfMessages",
                "ApproximateNumberOfMessagesNotVisible",
            ],
        )["Attributes"]
        return any(int(value) for value in queued.values())

    def plan(self, codes: list[str] | None) -> dict:
        response = self.lambdas.invoke(
            FunctionName=os.environ["PLANNER_FUNCTION_NAME"],
            Payload=json.dumps({"codes": codes, "trigger": "manual"}).encode(),
        )
        payload = json.loads(response["Payload"].read())
        if response.get("FunctionError"):
            raise RuntimeError(f"planner failed: {payload}")
        return payload

    def rebuild(self, force: bool) -> None:
        self.sfn.start_execution(
            stateMachineArn=os.environ["STATE_MACHINE_ARN"], input=json.dumps({"force": force})
        )


def handler(event: dict, context: Any) -> dict:
    import boto3  # provided by the Lambda runtime

    store = S3Store(os.environ["DATA_LAKE_BUCKET"], boto3.client("s3"))
    pipeline = AwsPipeline(
        boto3.client("stepfunctions"), boto3.client("sqs"), boto3.client("lambda")
    )
    return handle(store, pipeline, event if isinstance(event, dict) else {}, datetime.now(UTC))
