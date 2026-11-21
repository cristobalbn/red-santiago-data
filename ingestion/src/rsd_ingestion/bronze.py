"""Bronze layer: raw red.cl payloads, versioned, stored only when they change.

Key layout (identical locally and in S3):
    bronze/redcl/recorrido/codsint=<code>/latest.json.gz
    bronze/redcl/recorrido/codsint=<code>/fetched_date=<YYYY-MM-DD>/<code>_<hash>.json.gz
    bronze/redcl/servicios/latest.json.gz
    bronze/redcl/servicios/fetched_date=<YYYY-MM-DD>/servicios_<hash>.json.gz
    bronze/redcl/_quarantine/<dataset>/fetched_date=<YYYY-MM-DD>/<name>.json.gz
"""

from __future__ import annotations

import gzip
import json
from dataclasses import dataclass
from datetime import date
from typing import Any
from urllib.parse import quote

from .canonical import canonical_json, content_hash
from .storage import ObjectStore

PREFIX = "bronze/redcl"
HASH_KEY = "content-hash"


@dataclass(frozen=True)
class WriteResult:
    changed: bool
    content_hash: str
    version_key: str | None = None


def _gzip(data: bytes) -> bytes:
    # mtime=0 keeps the output deterministic for identical content.
    return gzip.compress(data, mtime=0)


def _segment(value: str) -> str:
    """Make a route code safe as a path segment."""
    return quote(value, safe="")


def route_prefix(code: str) -> str:
    return f"{PREFIX}/recorrido/codsint={_segment(code)}"


def write_if_changed(
    store: ObjectStore, dataset_prefix: str, name: str, payload: Any, fetched: date
) -> WriteResult:
    """Store a new version only if its canonical hash differs from `latest`."""
    digest = content_hash(payload)
    latest_key = f"{dataset_prefix}/latest.json.gz"
    previous = store.get_metadata(latest_key)
    if previous is not None and previous.get(HASH_KEY) == digest:
        return WriteResult(changed=False, content_hash=digest)

    body = _gzip(canonical_json(payload))
    metadata = {HASH_KEY: digest, "fetched-date": fetched.isoformat()}
    version_key = f"{dataset_prefix}/fetched_date={fetched.isoformat()}/{name}_{digest}.json.gz"
    store.put(version_key, body, metadata)
    store.put(latest_key, body, metadata)
    return WriteResult(changed=True, content_hash=digest, version_key=version_key)


def read_latest(store: ObjectStore, dataset_prefix: str) -> Any | None:
    body = store.get(f"{dataset_prefix}/latest.json.gz")
    return None if body is None else json.loads(gzip.decompress(body))


def quarantine(store: ObjectStore, dataset: str, name: str, raw: Any, fetched: date) -> str:
    """Keep payloads that broke the contract, for later inspection."""
    key = (
        f"{PREFIX}/_quarantine/{dataset}/fetched_date={fetched.isoformat()}/"
        f"{_segment(name)}.json.gz"
    )
    store.put(key, _gzip(json.dumps(raw, ensure_ascii=False).encode("utf-8")))
    return key
