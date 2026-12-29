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
    ["NAME-IAU Malmok", "NAME Malmok", "Malmok"],
    ["alpha Canis Majoris", "alf CMa"],
    ["xi Bootis", "ksi Boo", "ξ Boötes"],
    ["Gaia DR3 5853498713190525696", "Gaia EDR3 5853498713190525696",
     "GaiaDR3 5853498713190525696"],
    ["HD 209458", "HD209458", "hd 209458"],
    ["WISE J0855-0714", "WISE 0855-0714", "WISE J0855−0714"],
    ["BD+20 307", "BD +20 307", "bd+20 307"],
    # SIMBAD's class markers and padding.
    ["NAME Proxima Centauri", "Proxima Centauri"],
    ["V* V645 Cen", "V645 Cen", "V*V645 Cen"],
    ["* alf CMa", "alf CMa", "alpha Canis Majoris"],
    ["NAME * 2 Cam AB", "2 Cam AB"],
    ["** STF 2272", "STF 2272"],
    ["Cl Melotte   22", "Melotte 22"],
    ["Cl* NGC 2516 SKV 123", "NGC 2516 SKV 123"],
    ["NAME CL SHAPLEY-CEN", "Shapley-Cen"],
    # CL before a constellation alone is a GCVS name, however the constellation is written.
    ["V* CL Tau", "CL Tau", "CL Tauri", "cl tau"],
    ["V* CL CMa", "CL Canis Majoris", "CL CMa"],
    ["M  31", "M31", "M 31"],
    ["HH  367A", "HH 367A"],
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
    ("V* V645 Cen", "V* V646 Cen"),
    ("NGC 2516", "Cl* NGC 2516 SKV 123"),
    # 'Cl' before coordinates is part of the designation, not a marker.
    ("Cl 0024+1654", "0024+1654"),
    # Nor before a constellation alone: CL Ori is a variable star, not Orion.
    ("V* CL Ori", "Orion"),
    ("CL Tau", "Tau"),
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
    ("NAME Barnard's star", "barnards star"),
    ("V* V645 Cen", "v 645 cen"),
    ("Cl Melotte   22", "melotte 22"),
    ("V* CL Tau", "cl tau"),
    ("CL Canis Majoris", "cl cma"),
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
