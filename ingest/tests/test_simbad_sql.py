"""SIMBAD's SQL helpers (db/migrations/0004_simbad.sql, 0020). Needs TEST_DATABASE_URL, like
test_normalize_identifier.py."""

import os

import psycopg
import pytest

DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")


@pytest.fixture(scope="module")
def db():
    with psycopg.connect(DATABASE_URL, autocommit=True) as conn:
        yield lambda query, *args: conn.execute(query, args).fetchone()[0]


@pytest.mark.parametrize(("raw", "expected"), [
    ("NAME Proxima Centauri", "Proxima Centauri"),
    ("* alf CMa", "alf CMa"),
    ("V* V645 Cen", "V645 Cen"),
    ("NAME * 2 Cam AB", "2 Cam AB"),
    ("** STF 2272", "STF 2272"),
    ("M  31", "M 31"),
    ("Cl Melotte   22", "Melotte 22"),
    ("Cl 0024+1654", "Cl 0024+1654"),
    ("Cl* NGC 2516 SKV 123", "NGC 2516 SKV 123"),
    ("HD 209458", "HD 209458"),
    ("NAME-IAU Malmok", "Malmok"),
])
def test_display_name(db, raw, expected):
    assert db("select simbad_display_name(%s)", raw) == expected


@pytest.mark.parametrize(("raw", "expected"), [
    ("NAME Sirius", "name"),
    ("NAME-IAU Malmok", "name-iau"),
    ("* alf CMa", "bayer_flamsteed"),
    ("** STF 2272", "double_star"),
    ("V* V645 Cen", "variable_star"),
    ("Cl* NGC 2516 SKV 123", "cluster_member"),
    ("Gaia DR3 5853498713190525696", "gaia_dr3"),
    ("Gaia EDR3 5853498713190525696", "gaia_dr3"),
    ("Gaia DR2 5853498713190525696", "gaia_dr2"),
    ("GJ 551", "gj"),
    ("Gl 551", "gj"),
    ("HIP 70890", "hip"),
    ("HD 209458", "hd"),
    ("TIC 388857263", "tic"),
    ("2MASS J14294291-6240465", "2mass"),
])
def test_namespace(db, raw, expected):
    assert db("select simbad_namespace(%s)", raw) == expected


@pytest.mark.parametrize(("otype", "path", "candidate", "expected"), [
    ("PM*", "* > PM*", 0, "star"),
    ("BY*", "* > ** > BY*", 0, "star"),
    ("**", "* > **", 0, "multiple_star"),
    ("BD*", "* > BD*", 0, "brown_dwarf"),
    ("Pl", "* > Pl", 0, "planet"),
    ("Pl?", "* > Pl", 1, None),
    ("PN", "* > Ev* > PN", 0, "nebula"),
    ("SN*", "* > Ev* > SN*", 0, "transient"),
    ("AGN", "G > AGN", 0, "galaxy"),
    ("G?", "G", 1, None),
    ("GrG", "GrG", 0, "galaxy_group"),
    ("ClG", "ClG", 0, "galaxy_cluster"),
    ("OpC", "Cl* > OpC", 0, "star_cluster"),
    ("MGr", "As* > MGr", 0, "stellar_association"),
    ("HII", "ISM > HII", 0, "nebula"),
    ("BH", "grv > BH", 0, "black_hole"),
    ("LeQ", "grv > gLe > LeQ", 0, "galaxy"),
    ("X", "X", 0, None),
    ("err", "err", 0, None),
])
def test_object_type(db, otype, path, candidate, expected):
    assert db("select simbad_object_type(%s, %s, %s)", otype, path, candidate) == expected


@pytest.mark.parametrize(("path", "expected"), [
    ("* > Ma* > sg* > s*r", "star"),  # s?r, a candidate red supergiant
    ("* > Ev* > LP*", "star"),  # LP?, a candidate long-period variable
    ("* > Pl", "planet"),  # Pl?
    ("* > LM* > BD*", "brown_dwarf"),  # BD?
    ("* > Ev* > PN", "nebula"),  # PN?
    ("G", "galaxy"),  # G?
    ("grv > BH", "black_hole"),  # BH?
    ("X", None),
])
def test_candidate_type(db, path, expected):
    """What a candidate type would map to, confirmed (db/migrations/0020)."""
    assert db("select simbad_candidate_type(%s)", path) == expected
