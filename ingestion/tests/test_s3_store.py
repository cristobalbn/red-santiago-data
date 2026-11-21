import io

import pytest

from rsd_ingestion.storage import S3Store


class ClientError(Exception):
    def __init__(self, code):
        self.response = {"Error": {"Code": code}}


class FakeS3:
    """Mimics the subset of the boto3 S3 client used by S3Store."""

    def __init__(self):
        self.objects = {}
        self.puts = []

    def put_object(self, Bucket, Key, Body, Metadata, **kwargs):
        self.objects[(Bucket, Key)] = (Body, Metadata)
        self.puts.append(kwargs)

    def head_object(self, Bucket, Key):
        if (Bucket, Key) not in self.objects:
            raise ClientError("404")
        return {"Metadata": self.objects[(Bucket, Key)][1]}

    def get_object(self, Bucket, Key):
        if (Bucket, Key) not in self.objects:
            raise ClientError("NoSuchKey")
        return {"Body": io.BytesIO(self.objects[(Bucket, Key)][0])}


def test_roundtrip_and_metadata():
    s3 = FakeS3()
    store = S3Store("lake", s3)
    store.put("a/b.json.gz", b"data", {"content-hash": "abc"})

    assert store.get("a/b.json.gz") == b"data"
    assert store.get_metadata("a/b.json.gz") == {"content-hash": "abc"}
    assert s3.puts[0] == {"ContentType": "application/json", "ContentEncoding": "gzip"}


def test_missing_objects_return_none():
    store = S3Store("lake", FakeS3())
    assert store.get("nope") is None
    assert store.get_metadata("nope") is None


def test_other_errors_propagate():
    s3 = FakeS3()
    s3.head_object = lambda **_: (_ for _ in ()).throw(ClientError("AccessDenied"))
    with pytest.raises(ClientError):
        S3Store("lake", s3).get_metadata("x")
