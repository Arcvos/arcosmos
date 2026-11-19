"""Which database a command uses: ingest/.env locally, ingest/.env.production with --prod."""

import os

import pytest

from arcosmos_ingest import config
from arcosmos_ingest.config import ConfigError, load_config

LOCAL = "postgresql://me:pw@localhost:5433/arcosmos"
PROD = "postgresql://admin:pw@prod.example.com:5432/arcosmos?sslmode=require"
R2 = ("R2_ACCOUNT_ID=0123456789abcdef0123456789abcdef\nR2_ACCESS_KEY_ID=key\n"
      "R2_SECRET_ACCESS_KEY=secret\nR2_BUCKET=arcosmos-dev\n")


@pytest.fixture
def ingest_root(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "INGEST_ROOT", tmp_path)
    # load_dotenv writes os.environ; give each test its own copy.
    monkeypatch.setattr(os, "environ", {k: v for k, v in os.environ.items()
                                        if k != "DATABASE_URL" and not k.startswith("R2_")})
    (tmp_path / ".env").write_text(f"DATABASE_URL={LOCAL}\n{R2}")
    return tmp_path


def test_local_reads_ingest_env(ingest_root):
    cfg = load_config()
    assert (cfg.database_url, cfg.production) == (LOCAL, False)


def test_prod_reads_its_own_file_and_shares_r2_with_local(ingest_root):
    (ingest_root / ".env.production").write_text(f"DATABASE_URL={PROD}\n")
    cfg = load_config(production=True)
    assert (cfg.database_url, cfg.production, cfg.database_host) == (PROD, True, "prod.example.com")
    assert cfg.r2 is not None and cfg.r2.bucket == "arcosmos-dev"


def test_a_database_url_in_the_shell_doesnt_redirect_prod(ingest_root):
    os.environ["DATABASE_URL"] = LOCAL
    (ingest_root / ".env.production").write_text(f"DATABASE_URL={PROD}\n")
    assert load_config(production=True).database_url == PROD


def test_prod_never_falls_back_to_the_local_database(ingest_root):
    with pytest.raises(ConfigError, match="doesn't exist"):
        load_config(production=True)
    (ingest_root / ".env.production").write_text("# nothing yet\n")
    with pytest.raises(ConfigError, match="doesn't set DATABASE_URL"):
        load_config(production=True)
