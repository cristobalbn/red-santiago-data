"""Object storage abstraction for the data lake.

The pipeline only needs three operations, mirrored on S3 semantics:
`get_metadata` (HEAD), `put` and `get`. `LocalStore` writes to a folder with the
same key layout the S3 bucket will use, so the whole flow can be exercised
offline; an S3 implementation will plug in behind the same protocol.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Protocol

METADATA_SUFFIX = ".metadata.json"


class ObjectStore(Protocol):
    def get_metadata(self, key: str) -> dict[str, str] | None:
        """Return user metadata of an object, or None if it does not exist."""

    def get(self, key: str) -> bytes | None:
        """Return the object body, or None if it does not exist."""

    def put(self, key: str, body: bytes, metadata: dict[str, str] | None = None) -> None:
        """Create or overwrite an object."""


class S3Store:
    """S3-backed store. `client` is a boto3 S3 client (provided by Lambda)."""

    def __init__(self, bucket: str, client: Any) -> None:
        self.bucket = bucket
        self.client = client

    @staticmethod
    def _is_missing(error: Exception) -> bool:
        code = getattr(error, "response", {}).get("Error", {}).get("Code")
        return code in {"404", "NoSuchKey", "NotFound"}

    def get_metadata(self, key: str) -> dict[str, str] | None:
        try:
            return self.client.head_object(Bucket=self.bucket, Key=key).get("Metadata", {})
        except Exception as error:
            if self._is_missing(error):
                return None
            raise

    def get(self, key: str) -> bytes | None:
        try:
            return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except Exception as error:
            if self._is_missing(error):
                return None
            raise

    def put(self, key: str, body: bytes, metadata: dict[str, str] | None = None) -> None:
        content_type = "application/json"
        extra = {"ContentEncoding": "gzip"} if key.endswith(".gz") else {}
        self.client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=body,
            Metadata=metadata or {},
            ContentType=content_type,
            **extra,
        )


class LocalStore:
    """Filesystem-backed store; metadata lives in a sidecar JSON file."""

    def __init__(self, root: str | Path) -> None:
        self.root = Path(root)

    def _path(self, key: str) -> Path:
        path = (self.root / key).resolve()
        if not path.is_relative_to(self.root.resolve()):
            raise ValueError(f"key escapes the store root: {key}")
        return path

    def get_metadata(self, key: str) -> dict[str, str] | None:
        path = self._path(key)
        if not path.exists():
            return None
        sidecar = path.with_name(path.name + METADATA_SUFFIX)
        return json.loads(sidecar.read_text(encoding="utf-8")) if sidecar.exists() else {}

    def get(self, key: str) -> bytes | None:
        path = self._path(key)
        return path.read_bytes() if path.exists() else None

    def put(self, key: str, body: bytes, metadata: dict[str, str] | None = None) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        sidecar = path.with_name(path.name + METADATA_SUFFIX)
        sidecar.write_text(json.dumps(metadata or {}, sort_keys=True), encoding="utf-8")
