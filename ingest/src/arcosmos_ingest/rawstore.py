"""Retained copies of the raw files each catalog release was built from.

Raw files are stored under raw/<catalog>/<release>/, tagged with the sha256 of the bytes
as downloaded. Uncompressed files are gzipped deterministically on the way in; files
that arrive gzipped are stored as they are.
"""

from __future__ import annotations

import gzip
import logging
import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import boto3
from botocore.config import Config as BotoConfig
from botocore.exceptions import BotoCoreError, ClientError

from .config import Config, R2Config

log = logging.getLogger(__name__)


class RawStoreError(RuntimeError):
    pass


@dataclass(frozen=True)
class StoredFile:
    uri: str
    stored_bytes: int


class RawStore(Protocol):
    def put(self, key: str, source: Path, sha256: str, *, compress: bool) -> StoredFile: ...


def gzip_file(source: Path, dest: Path) -> None:
    # mtime=0 and no embedded file name, so the same input always produces the same bytes.
    with (
        open(source, "rb") as src,
        open(dest, "wb") as raw,
        gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as gz,
    ):
        shutil.copyfileobj(src, gz, 1 << 20)


class LocalRawStore:
    """Fallback for development before R2 credentials are configured."""

    def __init__(self, root: Path):
        self.root = root

    def put(self, key: str, source: Path, sha256: str, *, compress: bool) -> StoredFile:
        dest = self.root / key
        marker = dest.with_name(dest.name + ".sha256")
        if dest.exists() and marker.exists() and marker.read_text().strip() == sha256:
            log.info("raw copy already retained at %s", dest)
        else:
            dest.parent.mkdir(parents=True, exist_ok=True)
            part = dest.with_name(dest.name + ".part")
            if compress:
                gzip_file(source, part)
            else:
                shutil.copyfile(source, part)
            part.replace(dest)
            marker.write_text(sha256 + "\n")
            log.info("retained raw copy at %s", dest)
        return StoredFile(uri=dest.resolve().as_uri(), stored_bytes=dest.stat().st_size)


class R2RawStore:
    def __init__(self, r2: R2Config, scratch_dir: Path):
        self.bucket = r2.bucket
        self.scratch_dir = scratch_dir
        self.client = boto3.client(
            "s3",
            endpoint_url=r2.endpoint_url,
            aws_access_key_id=r2.access_key_id,
            aws_secret_access_key=r2.secret_access_key,
            region_name="auto",
            config=BotoConfig(
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
                retries={"max_attempts": 5, "mode": "standard"},
                # Room for several multipart uploads at once, and for the Gaia build's fetch
                # pool (up to 64 threads) reading an earlier build's tiles beside its workers.
                max_pool_connections=128,
            ),
        )

    def check_access(self) -> None:
        """Fail before any download if the endpoint, credentials or bucket are wrong."""
        try:
            self.client.list_objects_v2(Bucket=self.bucket, MaxKeys=1)
        except (ClientError, BotoCoreError) as exc:
            raise RawStoreError(f"Can't reach R2 bucket {self.bucket!r}: {exc}") from exc

    def head(self, key: str) -> dict | None:
        """The object's HEAD response (size, ETag, user metadata), or None if it's absent."""
        try:
            return self.client.head_object(Bucket=self.bucket, Key=key)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
                return None
            raise

    def put(self, key: str, source: Path, sha256: str, *, compress: bool,
            metadata: dict[str, str] | None = None) -> StoredFile:
        """Upload unless the object already holds these bytes. `metadata` is stored with
        the object as user metadata, alongside its sha256."""
        uri = f"r2://{self.bucket}/{key}"
        head = self.head(key)
        if head and head.get("Metadata", {}).get("sha256") == sha256:
            log.info("raw copy already in %s", uri)
            return StoredFile(uri=uri, stored_bytes=head["ContentLength"])

        self.scratch_dir.mkdir(parents=True, exist_ok=True)
        gz = self.scratch_dir / f"{source.name}.gz"
        upload = gz if compress else source
        gzipped = compress or source.suffix == ".gz"
        try:
            if compress:
                gzip_file(source, gz)
            size = upload.stat().st_size
            log.info("uploading %s (%.1f MB)", uri, size / 1e6)
            self.client.upload_file(
                str(upload),
                self.bucket,
                key,
                ExtraArgs={
                    "ContentType": "application/gzip" if gzipped else "application/octet-stream",
                    "Metadata": (metadata or {}) | {"sha256": sha256},
                },
            )
        finally:
            gz.unlink(missing_ok=True)
        return StoredFile(uri=uri, stored_bytes=size)


def open_raw_store(cfg: Config) -> RawStore:
    if cfg.r2:
        store = R2RawStore(cfg.r2, cfg.data_dir / "tmp")
        store.check_access()
        return store
    log.warning(
        "R2 is not configured; retaining raw files locally under %s", cfg.data_dir / "raw"
    )
    return LocalRawStore(cfg.data_dir / "raw")
