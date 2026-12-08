"""The review board: which payloads are held, why, and what was decided.

`ops/quarantine/state.json` is the source of truth; the documents under
`serving/` are derived from it for the web (contract in
documentation/architecture/quarantine-contract.md).
"""

from __future__ import annotations

import gzip
import hashlib
import json
from datetime import datetime
from typing import Any
from urllib.parse import quote

from .. import bronze
from ..redcl.contracts import DIRECTIONS
from ..storage import ObjectStore

STATE_KEY = "ops/quarantine/state.json"
SERVING_KEY = "serving/quarantine.json"
CANDIDATES = "ops/quarantine/candidates"
LISTING = "_servicios"
DECIDED_LIMIT = 50
EXAMPLES = 5


def candidate_key(code: str, digest: str) -> str:
    return f"{CANDIDATES}/{quote(code, safe='')}/{digest}.json.gz"


def save_candidate(store: ObjectStore, code: str, digest: str, payload: Any) -> None:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    store.put(candidate_key(code, digest), gzip.compress(body, mtime=0))


def load_candidate(store: ObjectStore, code: str, digest: str) -> Any:
    body = store.get(candidate_key(code, digest))
    if body is None:
        raise LookupError(f"missing candidate {code}/{digest}")
    return json.loads(gzip.decompress(body))


def load_state(store: ObjectStore) -> dict:
    body = store.get(STATE_KEY)
    if body is None:
        return {"cases": {}, "decided": [], "rejected": [], "accepted": []}
    return json.loads(body)


def revision(case: dict) -> str:
    parts = sorted(f"{item['code']}:{item['hash']}" for item in case["items"])
    parts.append(str((case.get("listing") or {}).get("hash")))
    return hashlib.sha1("|".join(parts).encode(), usedforsecurity=False).hexdigest()[:12]


def _number(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _items(value: Any) -> list:
    return value if isinstance(value, list) else []


def _entry(value: Any) -> dict:
    return value if isinstance(value, dict) else {}


def _point(value: Any) -> tuple[float | None, float | None]:
    value = _items(value)
    return (_number(value[0]), _number(value[1])) if len(value) > 1 else (None, None)


def _snapshot(payload: Any) -> dict | None:
    """The part of a route the reviewer compares, tolerant of any shape."""
    if not isinstance(payload, dict):
        return None
    directions = []
    for direction in DIRECTIONS:
        data = _entry(payload.get(direction))
        if not data:
            continue
        stops = []
        for stop in map(_entry, _items(data.get("paraderos"))):
            lat, lon = _point(stop.get("pos"))
            stops.append(
                {"code": stop.get("cod"), "name": stop.get("name"), "lat": lat, "lon": lon}
            )
        path = [_point(point) for point in _items(data.get("path"))]
        directions.append(
            {
                "direction": direction,
                "destination": data.get("destino"),
                "stops": stops,
                "path": [[lon, lat] for lat, lon in path if lat is not None and lon is not None],
                "schedules": [
                    {"dayType": h.get("tipoDia"), "start": h.get("inicio"), "end": h.get("fin")}
                    for h in map(_entry, _items(data.get("horarios")))
                ],
            }
        )
    return {"operator": _entry(payload.get("negocio")).get("nombre"), "directions": directions}


def _title(case: dict) -> str:
    count = len(case["items"])
    if case["kind"] == "sweep":
        return f"Barrido completo retenido: {count} recorrido(s) con cambios"
    if case["kind"] == "structure":
        return f"{case['findings'][0]['detail']} ({count} recorrido(s))"
    code = case["items"][0]["code"]
    if case["kind"] == "contract":
        return f"Recorrido {code}: formato que no se puede procesar"
    return f"Recorrido {code}: {case['items'][0]['findings'][0]['detail']}"


def _summary(case: dict) -> list[dict]:
    """Findings of the whole case, with how many routes each one affects."""
    totals: dict[tuple[str, str], int] = {}
    for item in case["items"]:
        for finding in item["findings"]:
            key = (finding["rule"], finding["detail"])
            totals[key] = totals.get(key, 0) + 1
    own = [{**reason, "routes": len(case["items"])} for reason in case.get("reasons", [])]
    ranked = sorted(totals.items(), key=lambda entry: -entry[1])[:20]
    return own + [{"rule": rule, "detail": detail, "routes": n} for (rule, detail), n in ranked]


def public_case(case: dict) -> dict:
    keys = ("id", "kind", "status", "revision", "title", "createdAt", "updatedAt", "runId")
    return {
        **{key: case[key] for key in keys},
        "approvable": case["kind"] != "contract",
        "itemCount": len(case["items"]),
        "codes": sorted(item["code"] for item in case["items"])[:50],
        "findings": case["findings"],
        **({"decision": case["decision"]} if "decision" in case else {}),
    }


def refresh(case: dict, now: datetime) -> None:
    """Recompute the derived fields after the held items changed."""
    current = revision(case)
    if case.get("revision") != current:
        case["updatedAt"] = now.isoformat(timespec="seconds")
    case["revision"] = current
    case["findings"] = _summary(case)
    case["title"] = _title(case)


def save(store: ObjectStore, state: dict, now: datetime) -> None:
    for case in state["cases"].values():
        examples = sorted(case["items"], key=lambda item: item["code"])[:EXAMPLES]
        detail = {
            "id": case["id"],
            "revision": case["revision"],
            "items": [_example(store, item) for item in examples],
        }
        store.put(f"serving/quarantine/{case['id']}.json", _json(detail))
    ordered = sorted(state["cases"].values(), key=lambda c: c["updatedAt"], reverse=True)
    document = {
        "updatedAt": now.isoformat(timespec="seconds"),
        "open": [public_case(case) for case in ordered],
        "decided": state["decided"][:DECIDED_LIMIT],
    }
    store.put(SERVING_KEY, _json(document))
    # Last: if anything above fails, retrying starts from the previous state.
    store.put(STATE_KEY, _json(state))


def _example(store: ObjectStore, item: dict) -> dict:
    return {
        "code": item["code"],
        "findings": item["findings"],
        "before": _snapshot(bronze.read_latest(store, bronze.route_prefix(item["code"]))),
        "after": _snapshot(load_candidate(store, item["code"], item["hash"])),
    }


def _json(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
