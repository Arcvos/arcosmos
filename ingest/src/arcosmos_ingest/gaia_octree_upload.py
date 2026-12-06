"""Uploads a Gaia octree (gaia_octree.py) to the public R2 bucket the Gaia app reads in
production.

The bucket is served on its own hostname, through Cloudflare's cache (ingest/README.md, "Gaia
slices and octrees"). Every file is stored as immutable, under a prefix that ends in a
version (`gaia/dr4/v1`), so the cache and browsers keep each for a year. A new build goes
under a new prefix, and nothing cached is ever stale or needs purging. An object already under
the prefix must therefore hold the same bytes: its ETag, the MD5 of a single-part upload, must
match the file's, or the upload stops.

Before anything is sent, every file the index names is checked: nodes/<key>.bin holds
count × record bytes, ids/<key>.bin and dr3/<key>.bin count × 8. index.json goes last, so
the octree is whole before its index can be read. A rerun sends only what isn't there yet.

It also writes robots.txt at the bucket's root, keeping crawlers off the whole hostname: the
site's own robots.txt doesn't cover another hostname.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import re
import threading
import time
from concurrent.futures import FIRST_EXCEPTION, ThreadPoolExecutor, wait
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import boto3
from botocore.config import Config as BotoConfig
from botocore.exceptions import BotoCoreError, ClientError

from .config import Config
from .releases import IngestError

log = logging.getLogger(__name__)

# A path under the bucket that ends in a version, such as gaia/dr4/v1.
PREFIX = re.compile(r"[a-z0-9][a-z0-9-]*(/[a-z0-9][a-z0-9-]*)*/v[0-9]+")
IMMUTABLE = "public, max-age=31536000, immutable"
ROBOTS = "User-agent: *\nDisallow: /\n"
ROBOTS_CACHE = "public, max-age=86400"
ID_BYTES = 8
DEFAULT_WORKERS = 48
PROGRESS_S = 10.0


@dataclass(frozen=True)
class OctreeFile:
    key: str          # relative to the octree's directory, with forward slashes
    path: Path
    size: int
    content_type: str


def plan(octree: Path) -> list[OctreeFile]:
    """Every file of the octree, index.json last, each checked against what the index says.

    Raises IngestError, before anything is sent, if one is missing or holds the wrong number
    of bytes.
    """
    index_path = octree / "index.json"
    try:
        index = json.loads(index_path.read_text())
    except (OSError, ValueError) as exc:
        raise IngestError(f"{octree} holds no readable index.json: {exc}") from exc
    if index.get("format") != "arcosmos-gaia-octree" or index.get("version") != 1:
        raise IngestError(f"{index_path} isn't an index of a version 1 Gaia octree")
    record_bytes = int(index["record"]["bytes"])
    dirs = {"nodes": record_bytes, "ids": ID_BYTES}
    if "dr3_ids" in index["record"]:
        dirs["dr3"] = ID_BYTES

    files: list[OctreeFile] = []
    problems: list[str] = []
    for name, per_star in dirs.items():
        # One directory listing gives every size (on Windows without a stat per file).
        try:
            with os.scandir(octree / name) as entries:
                sizes = {e.name: e.stat().st_size for e in entries if e.is_file()}
        except OSError as exc:
            raise IngestError(f"can't list {octree / name}: {exc}") from exc
        for key, count in zip(index["nodes"]["key"], index["nodes"]["count"], strict=True):
            file = f"{key}.bin"
            expected = count * per_star
            if file not in sizes:
                problems.append(f"{name}/{file} is missing")
            elif sizes[file] != expected:
                problems.append(f"{name}/{file} holds {sizes[file]:,} bytes, not {expected:,}")
            else:
                files.append(OctreeFile(f"{name}/{file}", octree / name / file, expected,
                                        "application/octet-stream"))
    if problems:
        more = f" (and {len(problems) - 5:,} more)" if len(problems) > 5 else ""
        raise IngestError(f"{octree} isn't a whole octree: {'; '.join(problems[:5])}{more}")
    files.append(OctreeFile("index.json", index_path, index_path.stat().st_size,
                            "application/json"))
    return files


def _existing(client: Any, bucket: str, prefix: str) -> dict[str, tuple[int, str]]:
    """Each object under the prefix: its size and ETag, without quotes."""
    found: dict[str, tuple[int, str]] = {}
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=bucket,
                                                                 Prefix=prefix + "/"):
        for obj in page.get("Contents", []):
            found[obj["Key"]] = (obj["Size"], obj["ETag"].strip('"'))
    return found


class _Tally:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.sent = self.sent_bytes = self.kept = 0

    def add(self, *, sent: bool, size: int) -> None:
        with self.lock:
            if sent:
                self.sent += 1
                self.sent_bytes += size
            else:
                self.kept += 1


def upload(octree: Path, *, client: Any, bucket: str, prefix: str,
           workers: int = DEFAULT_WORKERS, dry_run: bool = False) -> dict[str, Any]:
    """Uploads the octree under `prefix` in `bucket`, and robots.txt at the bucket's root."""
    prefix = prefix.strip("/")
    if not PREFIX.fullmatch(prefix):
        raise IngestError(f"the prefix {prefix!r} must be lower-case path segments ending in a "
                          "version, such as gaia/dr4/v1: its files are cached as immutable, so "
                          "a new build needs a new version")
    files = plan(octree)
    total = sum(f.size for f in files)
    log.info("%s: %s files, %.2f GB, every one as the index says", octree, f"{len(files):,}",
             total / 1e9)
    try:
        existing = _existing(client, bucket, prefix)
    except (ClientError, BotoCoreError) as exc:
        raise IngestError(f"can't list r2://{bucket}/{prefix}/: {exc}. The R2 API token in "
                          "ingest/.env must include this bucket, with Object Read & Write.") \
            from exc
    log.info("r2://%s/%s/ already holds %s objects", bucket, prefix, f"{len(existing):,}")

    if dry_run:
        missing = [f for f in files if f"{prefix}/{f.key}" not in existing]
        return {"bucket": bucket, "prefix": prefix, "files": len(files), "bytes": total,
                "already_there": len(files) - len(missing), "to_send": len(missing),
                "bytes_to_send": sum(f.size for f in missing), "dry_run": True}

    tally = _Tally()

    def send(f: OctreeFile) -> None:
        data = f.path.read_bytes()
        if len(data) != f.size:
            raise IngestError(f"{f.path} changed while uploading")
        md5 = hashlib.md5(data)
        key = f"{prefix}/{f.key}"
        there = existing.get(key)
        if there is not None:
            if there != (f.size, md5.hexdigest()):
                raise IngestError(
                    f"r2://{bucket}/{key} holds other bytes than {f.path}. Files under a "
                    "version are cached as immutable: upload this build under a new version.")
            tally.add(sent=False, size=f.size)
            return
        try:
            client.put_object(Bucket=bucket, Key=key, Body=data, ContentType=f.content_type,
                              CacheControl=IMMUTABLE,
                              ContentMD5=base64.b64encode(md5.digest()).decode())
        except (ClientError, BotoCoreError) as exc:
            raise IngestError(f"couldn't upload r2://{bucket}/{key}: {exc}. Run the upload "
                              "again: it sends only what isn't there yet.") from exc
        tally.add(sent=True, size=f.size)

    started = time.monotonic()
    body, index = files[:-1], files[-1]
    with ThreadPoolExecutor(max_workers=workers) as pool:
        pending = {pool.submit(send, f) for f in body}
        last = started
        while pending:
            done, pending = wait(pending, timeout=PROGRESS_S, return_when=FIRST_EXCEPTION)
            for future in done:
                if future.exception() is not None:
                    for other in pending:
                        other.cancel()
                    future.result()  # raises it
            now = time.monotonic()
            if now - last >= PROGRESS_S:
                last = now
                seconds = now - started
                log.info("%s of %s files (%s sent, %.2f GB, %.0f MB/s)",
                         f"{tally.sent + tally.kept:,}", f"{len(body):,}", f"{tally.sent:,}",
                         tally.sent_bytes / 1e9, tally.sent_bytes / 1e6 / max(seconds, 1e-9))
    send(index)
    try:
        client.put_object(Bucket=bucket, Key="robots.txt", Body=ROBOTS.encode(),
                          ContentType="text/plain; charset=utf-8", CacheControl=ROBOTS_CACHE)
    except (ClientError, BotoCoreError) as exc:
        raise IngestError(f"couldn't upload r2://{bucket}/robots.txt: {exc}") from exc

    # Read the listing back: every file there, at its size.
    after = _existing(client, bucket, prefix)
    wrong = [f.key for f in files if after.get(f"{prefix}/{f.key}", (None,))[0] != f.size]
    if wrong:
        raise IngestError(f"{len(wrong):,} files aren't in r2://{bucket}/{prefix}/ as sent, "
                          f"such as {wrong[0]}. Run the upload again.")
    return {"bucket": bucket, "prefix": prefix, "files": len(files), "bytes": total,
            "sent": tally.sent, "already_there": tally.kept, "bytes_sent": tally.sent_bytes,
            "seconds": round(time.monotonic() - started, 1)}


def run(cfg: Config, *, octree: Path, bucket: str, prefix: str,
        workers: int = DEFAULT_WORKERS, dry_run: bool = False) -> dict[str, Any]:
    """`upload`, with the R2 account and credentials of ingest/.env (R2_*)."""
    if cfg.r2 is None:
        raise IngestError("The octree is uploaded to R2. Set the R2_* variables in ingest/.env.")
    client = boto3.client(
        "s3",
        endpoint_url=cfg.r2.endpoint_url,
        aws_access_key_id=cfg.r2.access_key_id,
        aws_secret_access_key=cfg.r2.secret_access_key,
        region_name="auto",
        config=BotoConfig(
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
            retries={"max_attempts": 8, "mode": "standard"},
            max_pool_connections=workers + 8,
        ),
    )
    return upload(octree, client=client, bucket=bucket, prefix=prefix, workers=workers,
                  dry_run=dry_run)
