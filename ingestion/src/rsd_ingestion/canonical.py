"""Canonical serialization so that identical content always yields the same hash.

The hash is what lets the pipeline store a route only when it actually changed.
"""

import hashlib
import json
from typing import Any


def canonical_json(payload: Any) -> bytes:
    """Serialize with sorted keys and no insignificant whitespace (UTF-8)."""
    return json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode(
        "utf-8"
    )


def content_hash(payload: Any) -> str:
    """MD5 hex digest of the canonical form.

    MD5 is used for change detection only (not security). The pipeline stores
    it as S3 object metadata, so the previous version can be compared with a
    cheap HEAD request instead of a download (objects are gzipped, so the S3
    ETag itself is not the hash of the canonical JSON).
    """
    return hashlib.md5(canonical_json(payload), usedforsecurity=False).hexdigest()
