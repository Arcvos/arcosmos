"""Name normalization (normalize_identifier, defined in db/migrations/0003_identity.sql).

The function lives in the database, so these tests need one with the migrations applied:

    TEST_DATABASE_URL=postgresql://... uv run pytest

They are skipped when TEST_DATABASE_URL isn't set.
"""

import os

import psycopg
import pytest

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")


@pytest.fixture(scope="module")
def normalize():
    with psycopg.connect(DATABASE_URL, autocommit=True) as conn:
        def run(value: str) -> str:
            return conn.execute("select normalize_identifier(%s)", (value,)).fetchone()[0]
        yield run


# Each group names one object several ways; all must share a lookup key.
SAME = [
    ["Proxima Centauri", "Proxima Cen", "proxima  cen", "PROXIMA CENTAURI"],
    ["Proxima Centauri b", "Proxima Cen b", "Proxima Cen-b"],
    ["GJ 551", "Gl 551", "Gliese 551", "GJ551", "gj 0551"],
    ["Barnard's Star", "Barnards star", "BARNARD’S STAR"],
    ["TRAPPIST-1", "TRAPPIST 1", "trappist1"],
    ["TRAPPIST-1 e", "TRAPPIST-1e", "trappist 1 e"],
    ["Kepler-186 f", "Kepler 186f", "kepler-186f"],
    ["alpha Centauri", "alf Cen", "α Cen", "Alpha Cen", "alp Cen", "Α Centauri"],
    ["tau Ceti", "tau Cet", "τ Cet"],
    ["eps Eridani", "epsilon Eri", "ε Eri"],
    ["51 Pegasi b", "51 Peg b"],
    ["47 Ursae Majoris", "47 UMa"],
    ["alpha Canis Majoris", "alf CMa"],
    ["xi Bootis", "ksi Boo", "ξ Boötes"],
    ["Gaia DR3 5853498713190525696", "Gaia EDR3 5853498713190525696",
     "GaiaDR3 5853498713190525696"],
    ["HD 209458", "HD209458", "hd 209458"],
    ["WISE J0855-0714", "WISE 0855-0714", "WISE J0855−0714"],
    ["BD+20 307", "BD +20 307", "bd+20 307"],
]

# Different objects whose names look alike; their keys must differ.
DIFFERENT = [
    ("WISE J0855-0714", "WISE J0855+0714"),
    ("BD+20 307", "BD-20 307"),
    ("PSR B1257+12", "PSR J1257+12"),
    ("GJ 551", "GJ 55.1"),
    ("TRAPPIST-1", "TRAPPIST-11"),
    ("HIP 70890", "HD 70890"),
    ("Kepler-186 f", "Kepler-18 6f"),
    ("Gaia DR3 5853498713190525696", "Gaia DR2 5853498713190525696"),
]

EXACT = [
    ("Proxima Centauri b", "proxima cen b"),
    ("Gliese 551", "gj 551"),
    ("Barnard's Star", "barnards star"),
    ("alpha Centauri", "alf cen"),
    ("Gaia EDR3 123", "gaia dr 3 123"),
    ("WISE J0855-0714", "wise 855 - 714"),
    ("BD+20 307", "bd + 20 307"),
    ("GJ 822.1", "gj 822.1"),
    ("47 Ursae Majoris b", "47 uma b"),
    ("Sun", "sun"),
]


@pytest.mark.parametrize("variants", SAME, ids=lambda v: v[0])
def test_variants_share_a_key(normalize, variants):
    keys = {v: normalize(v) for v in variants}
    assert len(set(keys.values())) == 1, keys


@pytest.mark.parametrize(("a", "b"), DIFFERENT)
def test_distinct_designations_stay_distinct(normalize, a, b):
    assert normalize(a) != normalize(b)


@pytest.mark.parametrize(("raw", "expected"), EXACT)
def test_exact_keys(normalize, raw, expected):
    assert normalize(raw) == expected
