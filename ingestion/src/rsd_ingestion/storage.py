"""Object storage abstraction for the data lake.

The pipeline needs a few operations, mirrored on S3 semantics:
`get_metadata` (HEAD), `put`, `get` and `list` (keys with their last write).
`LocalStore` writes to a folder with the same key layout the S3 bucket uses,
so the whole flow can be exercised offline.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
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

    def list(self, prefix: str) -> list[tuple[str, datetime]]:
        """Keys under a prefix with their last-modified time (UTC)."""

    def put_if_absent(self, key: str, body: bytes) -> bool:
        """Create an object only if the key is free (used as a lock)."""

    def delete(self, key: str) -> None:
        """Remove an object, if it exists."""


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

    def put_if_absent(self, key: str, body: bytes) -> bool:
        try:
            self.client.put_object(Bucket=self.bucket, Key=key, Body=body, IfNoneMatch="*")
        except Exception as error:
            code = getattr(error, "response", {}).get("Error", {}).get("Code")
            if code in {"PreconditionFailed", "ConditionalRequestConflict"}:
                return False
            raise
        return True

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)

    def list(self, prefix: str) -> list[tuple[str, datetime]]:
        keys: list[tuple[str, datetime]] = []
        paginator = self.client.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=self.bucket, Prefix=prefix):
            keys += [(item["Key"], item["LastModified"]) for item in page.get("Contents", [])]
        return keys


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

    def put_if_absent(self, key: str, body: bytes) -> bool:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with path.open("xb") as handle:
                handle.write(body)
        except FileExistsError:
            return False
        return True

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)

    def list(self, prefix: str) -> list[tuple[str, datetime]]:
        root = self.root.resolve()
        found = []
        for path in root.rglob("*"):
            key = path.relative_to(root).as_posix()
            if path.is_file() and key.startswith(prefix) and not key.endswith(METADATA_SUFFIX):
                found.append((key, datetime.fromtimestamp(path.stat().st_mtime, UTC)))
        return sorted(found)
