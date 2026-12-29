"""The fixture database's file and its guards (fixture.py). No database."""

import json
import tarfile

import pytest

from arcosmos_ingest import fixture
from arcosmos_ingest.releases import IngestError


@pytest.fixture(scope="module")
def archive():
    with tarfile.open(fixture.ARCHIVE, "r:xz") as tar:
        members = tar.getmembers()
        manifest = json.load(tar.extractfile(fixture.MANIFEST))
    return members, manifest


def test_the_file_was_extracted_from_the_selection_beside_it(archive):
    _, manifest = archive
    assert manifest["selection_sha256"] == fixture._digest(fixture.SELECTION), (
        "selection.toml changed: run `pnpm ingest fixture-extract` and commit both")


def test_the_file_holds_catalog_tables_and_nothing_else(archive):
    members, _ = archive
    allowed = {fixture.MANIFEST, *(f"{t.view}.csv" for t in fixture.TABLES),
               *(f"simbad.{t}.csv" for t in fixture.SIMBAD_TABLES)}
    assert {m.name for m in members} <= allowed
    # Nothing of the machine or the moment, so the same rows give the same bytes.
    assert {(m.mtime, m.uid, m.gid, m.uname, m.gname) for m in members} == {(0, 0, 0, "", "")}


@pytest.mark.parametrize("url", [
    None, "", "postgresql://u:p@localhost:5433/arcosmos", "postgresql://u:p@db.example.com/",
])
def test_only_a_database_named_as_a_fixture_is_loaded(monkeypatch, url):
    # Loading empties the database, so DATABASE_URL never stands in for it.
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost:5433/other_fixture")
    if url is None:
        monkeypatch.delenv(fixture.URL_VAR, raising=False)
    else:
        monkeypatch.setenv(fixture.URL_VAR, url)
    with pytest.raises(IngestError):
        fixture.fixture_url()
