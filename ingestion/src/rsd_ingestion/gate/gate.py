"""Write-audit-publish for one finished sweep.

The fetcher leaves every changed payload as a candidate. Here the whole run is
judged at once: clean candidates are published to Bronze, anomalous ones are
held on the review board, and a suspicious sweep is held entirely.
"""

from __future__ import annotations

import hashlib
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime

from .. import bronze
from ..canonical import content_hash
from ..storage import ObjectStore
from . import board, rules

SERVICES_PREFIX = f"{bronze.PREFIX}/servicios"
SWEEP_CHANGED_LIMIT = 0.30
SWEEP_REMOVED_LIMIT = 0.05
# Below this many routes a ratio means nothing (only matters for tiny datasets).
SWEEP_MIN = 3
SWEEP_ID = "sweep"
# Present while Bronze holds something Silver/Gold have not been built from.
UNBUILT_KEY = "ops/quarantine/unbuilt"
# Route results that say what the source publishes now (a fetch error says nothing).
SEEN = ("new", "changed", "unchanged", "contract_error")


@dataclass
class Outcome:
    published: int = 0
    held: int = 0
    notices: list[str] = field(default_factory=list)


class DecisionError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _publish(store: ObjectStore, code: str, digest: str, fetched: str) -> None:
    payload = board.load_candidate(store, code, digest)
    if content_hash(payload) != digest:
        raise DecisionError("conflict", f"El contenido retenido de {code} no es el revisado.")
    if code == board.LISTING:
        prefix, name = SERVICES_PREFIX, "servicios"
    else:
        prefix, name = bronze.route_prefix(code), code
    # Marked first: a crash after writing must still lead to a rebuild.
    store.put(UNBUILT_KEY, uuid.uuid4().hex.encode())
    bronze.write_if_changed(store, prefix, name, payload, date.fromisoformat(fetched))


def unbuilt_marker(store: ObjectStore) -> str:
    return (store.get(UNBUILT_KEY) or b"").decode()


def mark_built(store: ObjectStore, marker: str) -> None:
    """Silver/Gold were rebuilt; keep the mark if something arrived meanwhile."""
    if marker and unbuilt_marker(store) == marker:
        store.delete(UNBUILT_KEY)


def _sweep_reasons(store: ObjectStore, run: dict, results: list[dict]) -> list[dict]:
    reasons = []
    changed = sum(r.get("status") == "changed" for r in results)
    listed = run.get("routes_listed") or 1
    if changed > SWEEP_MIN and changed / listed > SWEEP_CHANGED_LIMIT:
        detail = f"Cambiaron {changed} de {listed} recorridos"
        reasons.append({"rule": "mass_change", "detail": detail})
    previous = bronze.read_latest(store, SERVICES_PREFIX) or []
    removed = run.get("routes_removed") or []
    if len(removed) > SWEEP_MIN and len(removed) / len(previous or removed) > SWEEP_REMOVED_LIMIT:
        detail = f"Desaparecieron {len(removed)} de {len(previous)} recorridos"
        reasons.append({"rule": "mass_removal", "detail": detail})
    return reasons


def _judge(store: ObjectStore, result: dict, accepted: set[str], fetched: str) -> dict:
    """One candidate as a board item; `kind` is None when it is clean."""
    code, digest = result["code"], result["hash"]
    item = {"code": code, "hash": digest, "fetched": fetched}
    if result["status"] == "contract_error":
        finding = {"rule": "contract", "detail": result.get("detail") or "Formato inesperado"}
        return {**item, "findings": [finding], "tokens": [], "kind": "contract"}
    payload = board.load_candidate(store, code, digest)
    before = bronze.read_latest(store, bronze.route_prefix(code))
    values = rules.value_findings(before, payload)
    tokens = sorted(rules.structure_tokens(payload) - accepted)
    return {
        **item,
        "findings": values + [rules.describe_token(token) for token in tokens],
        "tokens": tokens,
        "kind": "values" if values else "structure" if tokens else None,
    }


def _case_id(item: dict) -> str:
    if item["kind"] == "structure":
        signature = "|".join(item["tokens"]).encode()
        return f"structure-{hashlib.sha1(signature, usedforsecurity=False).hexdigest()[:10]}"
    prefix = "contract" if item["kind"] == "contract" else "route"
    return f"{prefix}-{item['code']}"


def _new_case(case_id: str, kind: str, run: dict, now: datetime) -> dict:
    stamp = now.isoformat(timespec="seconds")
    return {
        "id": case_id,
        "kind": kind,
        "status": "pending",
        "createdAt": stamp,
        "updatedAt": stamp,
        "runId": run["run_id"],
        "items": [],
    }


def _forget(cases: dict, codes: set[str]) -> None:
    for case in cases.values():
        case["items"] = [item for item in case["items"] if item["code"] not in codes]


def apply_gate(store: ObjectStore, run: dict, results: list[dict], now: datetime) -> Outcome:
    """Publish or hold the candidates of a finished run. Safe to run again."""
    state = board.load_state(store)
    cases: dict[str, dict] = state["cases"]
    known = {case_id: case.get("revision") for case_id, case in cases.items()}
    rejected, accepted = set(state["rejected"]), set(state["accepted"])
    outcome = Outcome()
    full = run.get("scope", "full") == "full"
    fetched = run["fetched_date"]

    # What this run saw replaces whatever was held for those routes.
    held_sweep = cases.get(SWEEP_ID)
    in_sweep = {item["code"] for item in held_sweep["items"]} if held_sweep else set()
    if full:
        cases.pop(SWEEP_ID, None)
        in_sweep = set()
    _forget(cases, {r["code"] for r in results if r.get("status") in SEEN})

    listing = run.get("listing")  # {"hash": ...} when the route list changed
    if listing and f"{board.LISTING}:{listing['hash']}" in rejected:
        outcome.held += 1
        listing = None
    fresh = []
    for result in results:
        if not result.get("hash") or result.get("status") not in SEEN:
            continue
        if f"{result['code']}:{result['hash']}" in rejected:
            outcome.held += 1  # still differs from the source, already decided
        else:
            fresh.append(result)

    items = [_judge(store, result, accepted, fetched) for result in fresh]
    # A partial load never replaces a held sweep, nor publishes its route list.
    pending = None if full else cases.get(SWEEP_ID)
    reasons = [] if pending else _sweep_reasons(store, run, fresh)
    sweep = pending
    if reasons:
        # A suspicious sweep is held whole: clean routes and the route list too.
        _forget(cases, {item["code"] for item in items})
        sweep = cases[SWEEP_ID] = _new_case(SWEEP_ID, "sweep", run, now)
        sweep["reasons"] = reasons
        in_sweep = {item["code"] for item in items}
    if listing:
        if sweep:
            sweep["listing"] = {**listing, "fetched": fetched}
        else:
            _publish(store, board.LISTING, listing["hash"], fetched)

    for item in items:
        # What cannot be processed is never part of something approvable.
        if item["kind"] != "contract" and item["code"] in in_sweep:
            sweep["items"].append(item)
        elif item["kind"] is None:
            _publish(store, item["code"], item["hash"], fetched)
            outcome.published += 1
            continue
        else:
            case_id = _case_id(item)
            if case_id not in cases:
                cases[case_id] = _new_case(case_id, item["kind"], run, now)
            cases[case_id]["items"].append(item)
            cases[case_id]["runId"] = run["run_id"]
        outcome.held += 1

    for case_id in [k for k, c in cases.items() if not c["items"] and not c.get("listing")]:
        del cases[case_id]
    for case in cases.values():
        board.refresh(case, now)
    outcome.notices = [
        case["title"] for case_id, case in cases.items() if known.get(case_id) != case["revision"]
    ]
    board.save(store, state, now)
    return outcome


def decide(
    store: ObjectStore,
    case_id: str,
    revision: str,
    decision: str,
    reason: str,
    actor: str,
    now: datetime,
) -> int:
    """Approve (publish exactly what was reviewed) or reject a held case.
    Returns how many objects were published."""
    state = board.load_state(store)
    case = state["cases"].get(case_id)
    if case is None:
        raise DecisionError("not_found", "El caso ya no está pendiente.")
    if case["revision"] != revision:
        raise DecisionError("conflict", "Los datos retenidos cambiaron: vuelve a revisarlos.")
    approve = decision == "approve"
    if approve and case["kind"] == "contract":
        raise DecisionError("invalid", "Un formato que no se puede procesar solo se descarta.")

    listing = case.get("listing")
    held = [(item["code"], item["hash"], item["fetched"]) for item in case["items"]]
    if listing:
        held.append((board.LISTING, listing["hash"], listing["fetched"]))
    if approve:
        for code, digest, fetched in held:
            _publish(store, code, digest, fetched)
        if case["kind"] in ("structure", "sweep"):
            tokens = {token for item in case["items"] for token in item["tokens"]}
            state["accepted"] = sorted(set(state["accepted"]) | tokens)
    else:
        keys = {f"{code}:{digest}" for code, digest, _ in held}
        state["rejected"] = sorted(set(state["rejected"]) | keys)

    case["status"] = "approved" if approve else "rejected"
    case["decision"] = {"by": actor, "reason": reason, "at": now.isoformat(timespec="seconds")}
    state["decided"] = [board.public_case(case), *state["decided"]][: board.DECIDED_LIMIT]
    del state["cases"][case_id]
    board.save(store, state, now)
    return len(held) if approve else 0
