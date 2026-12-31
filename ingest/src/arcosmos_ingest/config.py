from __future__ import annotations

import os
import re
import subprocess
from dataclasses import dataclass
from functools import cache
from importlib.metadata import version
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import dotenv_values, load_dotenv

# config.py -> arcosmos_ingest -> src -> ingest -> repo root
REPO_ROOT = Path(__file__).resolve().parents[3]
INGEST_ROOT = REPO_ROOT / "ingest"

R2_VARS = ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET")

# DATABASE_WORK_MEM: the work_mem each ingest connection sets for itself (db.connect), so
# its sorts and hash joins stay in memory rather than spilling to temporary files. Written
# as PostgreSQL writes memory, a whole number and kB, MB or GB. Unset, the server's default.
WORK_MEM_VAR = "DATABASE_WORK_MEM"
WORK_MEM = re.compile(r"[1-9][0-9]*(kB|MB|GB)")

# OWN_ACCOUNTS: Arcosmos's own accounts, which `growth` leaves out of its figures: account ids
# or sign-in email addresses, separated by commas. They live here, not in the code, because the
# repo is public.
OWN_ACCOUNTS_VAR = "OWN_ACCOUNTS"
RESTORED_VAR = "RESTORED_DATABASE_URL"


class ConfigError(RuntimeError):
    pass


@dataclass(frozen=True)
class R2Config:
    endpoint_url: str
    access_key_id: str
    secret_access_key: str
    bucket: str


R2_HOST_SUFFIX = ".r2.cloudflarestorage.com"


def _r2_endpoint(account: str, bucket: str) -> str:
    """Accept either the account ID or the S3 endpoint URL the R2 dashboard shows.

    The URL form keeps any jurisdiction label (e.g. <id>.eu.r2.cloudflarestorage.com).
    """
    if "://" in account or R2_HOST_SUFFIX in account:
        parts = urlsplit(account if "://" in account else f"https://{account}")
        host = parts.hostname or ""
        path_bucket = parts.path.strip("/")
        if path_bucket and path_bucket != bucket:
            raise ConfigError(
                f"R2_ACCOUNT_ID points at bucket {path_bucket!r} but R2_BUCKET is {bucket!r}."
            )
    else:
        host = f"{account}{R2_HOST_SUFFIX}"
    account_id = host.split(".")[0]
    if not host.endswith(R2_HOST_SUFFIX) or not re.fullmatch(r"[0-9a-f]{32}", account_id):
        raise ConfigError(
            "R2_ACCOUNT_ID should be your 32-character account ID, or the S3 endpoint URL "
            "shown with the API token (https://<account id>.r2.cloudflarestorage.com)."
        )
    return f"https://{host}"


@dataclass(frozen=True)
class Config:
    database_url: str
    data_dir: Path
    migrations_dir: Path
    r2: R2Config | None
    production: bool = False
    # The work_mem ingest connections set, or None for the server's default.
    work_mem: str | None = None
    # Our own accounts in this database, as OWN_ACCOUNTS names them.
    own_accounts: tuple[str, ...] = ()
    # A restored copy of this database, for restore-check, or None.
    restored_database_url: str | None = None

    @property
    def database_host(self) -> str:
        return urlsplit(self.database_url).hostname or "?"


def load_config(*, production: bool = False) -> Config:
    """Settings from the environment, ingest/.env and, for production, ingest/.env.production.

    Real environment variables win over the files, except that production's database is
    always the one ingest/.env.production names: a DATABASE_URL left in the shell can't
    redirect it, and a file without one doesn't fall back to the local database. Other
    settings (R2) come from ingest/.env.production first, then ingest/.env.

    DATABASE_WORK_MEM belongs to its database as DATABASE_URL does: production's comes from
    ingest/.env.production alone, so a value tuned for the local server never reaches it. So
    does OWN_ACCOUNTS, which names accounts of one database, and RESTORED_DATABASE_URL, a copy
    of it.
    """
    if production:
        path = INGEST_ROOT / ".env.production"
        if not path.is_file():
            raise ConfigError(
                "ingest/.env.production doesn't exist. Copy ingest/.env.production.example "
                "to it and fill in production's DATABASE_URL."
            )
        database_url = (dotenv_values(path).get("DATABASE_URL") or "").strip()
        if not database_url:
            raise ConfigError("ingest/.env.production doesn't set DATABASE_URL.")
        work_mem = (dotenv_values(path).get(WORK_MEM_VAR) or "").strip()
        own_accounts = dotenv_values(path).get(OWN_ACCOUNTS_VAR) or ""
        restored = (dotenv_values(path).get(RESTORED_VAR) or "").strip()
        load_dotenv(path)
    load_dotenv(INGEST_ROOT / ".env")

    if not production:
        database_url = os.environ.get("DATABASE_URL", "")
        if not database_url:
            raise ConfigError(
                "DATABASE_URL is not set. Copy ingest/.env.example to ingest/.env and fill it in."
            )
        work_mem = os.environ.get(WORK_MEM_VAR, "").strip()
        own_accounts = os.environ.get(OWN_ACCOUNTS_VAR, "")
        restored = os.environ.get(RESTORED_VAR, "").strip()
    if work_mem and not WORK_MEM.fullmatch(work_mem):
        raise ConfigError(
            f"{WORK_MEM_VAR} should be a whole number and a unit, as PostgreSQL writes "
            f"memory: 64MB, 1GB. It is {work_mem!r}."
        )

    r2_values = {name: os.environ.get(name, "").strip() for name in R2_VARS}
    missing = [name for name, value in r2_values.items() if not value]
    if len(missing) == len(R2_VARS):
        r2 = None
    elif missing:
        raise ConfigError(f"R2 is partly configured. Missing: {', '.join(missing)}")
    else:
        r2 = R2Config(
            endpoint_url=_r2_endpoint(r2_values["R2_ACCOUNT_ID"], r2_values["R2_BUCKET"]),
            access_key_id=r2_values["R2_ACCESS_KEY_ID"],
            secret_access_key=r2_values["R2_SECRET_ACCESS_KEY"],
            bucket=r2_values["R2_BUCKET"],
        )

    return Config(
        database_url=database_url,
        data_dir=Path(os.environ.get("ARCOSMOS_DATA_DIR", REPO_ROOT / "data")),
        migrations_dir=REPO_ROOT / "db" / "migrations",
        r2=r2,
        production=production,
        work_mem=work_mem or None,
        own_accounts=tuple(a.strip() for a in own_accounts.split(",") if a.strip()),
        restored_database_url=restored or None,
    )


@cache
def ingest_version() -> str:
    """Package version plus the git commit, so every release records the code that loaded it."""
    base = version("arcosmos-ingest")
    try:
        commit = subprocess.run(
            ["git", "rev-parse", "--short=12", "HEAD"],
            cwd=REPO_ROOT, capture_output=True, text=True, check=True,
        ).stdout.strip()
        dirty = subprocess.run(
            ["git", "status", "--porcelain", "--", "ingest", "db"],
            cwd=REPO_ROOT, capture_output=True, text=True, check=True,
        ).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return base
    return f"{base}+{commit}{'.dirty' if dirty else ''}"
