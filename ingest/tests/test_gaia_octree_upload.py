"""The octree upload, against a stand-in for R2's S3 API."""

from __future__ import annotations

import base64
import hashlib
import json
import threading
from pathlib import Path

import pytest

from arcosmos_ingest.gaia_octree_upload import IMMUTABLE, ROBOTS, upload
from arcosmos_ingest.releases import IngestError


class FakeR2:
    """The S3 calls the upload makes: listing by prefix, and PUT with Content-MD5."""

    def __init__(self) -> None:
        self.objects: dict[str, dict] = {}
        self.puts: list[str] = []
        self.lock = threading.Lock()

    def put_object(self, *, Bucket: str, Key: str, Body: bytes, ContentType: str,
                   CacheControl: str, ContentMD5: str | None = None) -> None:
        md5 = hashlib.md5(Body)
        if ContentMD5 is not None:
            assert base64.b64decode(ContentMD5) == md5.digest()
        with self.lock:
            self.objects[Key] = {"Body": Body, "ContentType": ContentType,
                                 "CacheControl": CacheControl, "ETag": f'"{md5.hexdigest()}"'}
            self.puts.append(Key)

    def get_paginator(self, name: str) -> "FakeR2":
        assert name == "list_objects_v2"
        return self

    def paginate(self, *, Bucket: str, Prefix: str):
        with self.lock:
            keys = sorted(k for k in self.objects if k.startswith(Prefix))
        # Two to a page, so paging is exercised.
        for i in range(0, max(len(keys), 1), 2):
            yield {"Contents": [{"Key": k, "Size": len(self.objects[k]["Body"]),
                                 "ETag": self.objects[k]["ETag"]} for k in keys[i:i + 2]]}


def octree(tmp_path: Path, *, dr4: bool = True) -> Path:
    """A tiny octree: three nodes, as gaia_octree.py lays them out."""
    root = tmp_path / "octree"
    nodes = {"r": 3, "r0": 2, "r07": 1}
    record: dict = {"bytes": 20}
    if dr4:
        record["dr3_ids"] = "dr3/<key>.bin"
    index = {"format": "arcosmos-gaia-octree", "version": 1, "record": record,
             "nodes": {"key": list(nodes), "count": list(nodes.values())}}
    for name, per_star in [("nodes", 20), ("ids", 8)] + ([("dr3", 8)] if dr4 else []):
        (root / name).mkdir(parents=True)
        for key, count in nodes.items():
            (root / name / f"{key}.bin").write_bytes(bytes([len(key)]) * (count * per_star))
    (root / "index.json").write_text(json.dumps(index))
    return root


def test_uploads_every_file_as_immutable_with_the_index_last(tmp_path: Path) -> None:
    r2 = FakeR2()
    summary = upload(octree(tmp_path), client=r2, bucket="b", prefix="gaia/dr4/v1", workers=4)

    assert summary["files"] == 10 and summary["sent"] == 10 and summary["already_there"] == 0
    assert r2.puts[-2:] == ["gaia/dr4/v1/index.json", "robots.txt"]
    assert sorted(r2.puts[:-2]) == sorted(
        f"gaia/dr4/v1/{d}/{k}.bin" for d in ("nodes", "ids", "dr3") for k in ("r", "r0", "r07"))
    node = r2.objects["gaia/dr4/v1/nodes/r0.bin"]
    assert len(node["Body"]) == 40
    assert node["CacheControl"] == IMMUTABLE == "public, max-age=31536000, immutable"
    assert node["ContentType"] == "application/octet-stream"
    assert r2.objects["gaia/dr4/v1/index.json"]["ContentType"] == "application/json"
    robots = r2.objects["robots.txt"]
    assert robots["Body"].decode() == ROBOTS and "immutable" not in robots["CacheControl"]


def test_a_rerun_sends_only_what_is_missing(tmp_path: Path) -> None:
    tree = octree(tmp_path)
    r2 = FakeR2()
    upload(tree, client=r2, bucket="b", prefix="gaia/dr4/v1")
    del r2.objects["gaia/dr4/v1/ids/r07.bin"]
    r2.puts.clear()

    summary = upload(tree, client=r2, bucket="b", prefix="gaia/dr4/v1")

    assert summary["sent"] == 1 and summary["already_there"] == 9
    assert r2.puts == ["gaia/dr4/v1/ids/r07.bin", "robots.txt"]


def test_a_dr3_octree_has_no_dr3_files(tmp_path: Path) -> None:
    r2 = FakeR2()
    summary = upload(octree(tmp_path, dr4=False), client=r2, bucket="b", prefix="gaia/dr3/v1")
    assert summary["files"] == 7
    assert not any(k.startswith("gaia/dr3/v1/dr3/") for k in r2.objects)


def test_a_file_of_the_wrong_size_stops_it_before_anything_is_sent(tmp_path: Path) -> None:
    tree = octree(tmp_path)
    (tree / "ids" / "r0.bin").write_bytes(b"\0" * 15)
    (tree / "dr3" / "r.bin").unlink()
    r2 = FakeR2()
    with pytest.raises(IngestError, match=r"ids/r0.bin holds 15 bytes, not 16.*dr3/r.bin is missing"):
        upload(tree, client=r2, bucket="b", prefix="gaia/dr4/v1")
    assert r2.puts == []


def test_other_bytes_under_the_same_version_stop_it(tmp_path: Path) -> None:
    tree = octree(tmp_path)
    r2 = FakeR2()
    upload(tree, client=r2, bucket="b", prefix="gaia/dr4/v1")
    (tree / "nodes" / "r.bin").write_bytes(b"\x07" * 60)  # same size, other bytes
    with pytest.raises(IngestError, match="new version"):
        upload(tree, client=r2, bucket="b", prefix="gaia/dr4/v1")


@pytest.mark.parametrize("prefix", ["gaia/dr4", "gaia/dr4/latest", "Gaia/DR4/v1", "../v1", ""])
def test_the_prefix_must_end_in_a_version(tmp_path: Path, prefix: str) -> None:
    r2 = FakeR2()
    with pytest.raises(IngestError, match="version"):
        upload(octree(tmp_path), client=r2, bucket="b", prefix=prefix)
    assert r2.puts == []


def test_a_dry_run_sends_nothing(tmp_path: Path) -> None:
    r2 = FakeR2()
    summary = upload(octree(tmp_path), client=r2, bucket="b", prefix="gaia/dr4/v1",
                     dry_run=True)
    assert summary["to_send"] == 10 and summary["bytes_to_send"] > 0
    assert r2.puts == []
