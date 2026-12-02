"""The Solar System compilation's file checks (sources/solar_system.py), and the file itself."""

import pytest

from arcosmos_ingest.releases import IngestError
from arcosmos_ingest.sources.solar_system import SOURCE, parse

BODY = '''
[[body]]
name = "Jupiter"
type = "planet"
orbits = "Sun"

  [[body.values]]
  quantity = "equatorial_radius"
  value = 71492
  error = 4
  unit = "km"
  basis = "Equatorial radius at the one-bar level"
  bibcode = "2018CeMDA.130...22A"
'''


def test_reads_a_body_and_its_values():
    c = parse(BODY)
    assert c.bodies == [{"name": "Jupiter", "type": "planet", "orbits": "Sun"}]
    assert c.entries == [{
        "body": "Jupiter", "quantity": "equatorial_radius", "value": 71492.0, "error": 4.0,
        "error_plus": None, "error_minus": None, "unit": "km",
        "basis": "Equatorial radius at the one-bar level", "bibcode": "2018CeMDA.130...22A",
        "note": None,
    }]


@pytest.mark.parametrize("change, problem", [
    (('type = "planet"', 'type = "moon"'), "unknown type 'moon'"),
    (('orbits = "Sun"', 'orbits = "jupiter"'), "orbits itself"),
    (('orbits = "Sun"\n', ''), "orbits must be non-empty text"),
    (('unit = "km"', 'unit = "R_earth"'), "equatorial_radius is written in km"),
    (('quantity = "equatorial_radius"', 'quantity = "mass"'), "unknown quantity 'mass'"),
    (('value = 71492', 'value = -71492'), "value must be positive"),
    (('bibcode = "2018CeMDA.130...22A"', 'bibcode = "Archinal 2018"'), "isn't an ADS bibcode"),
])
def test_rejects_a_bad_body_or_value(change, problem):
    with pytest.raises(IngestError, match=problem):
        parse(BODY.replace(*change))


def test_rejects_a_body_listed_twice():
    with pytest.raises(IngestError, match="listed twice"):
        parse(BODY + BODY.split("\n  [[body.values]]")[0].replace("Jupiter", "JUPITER"))


def test_the_file_is_valid_and_each_planet_has_its_three_radii():
    c = parse(SOURCE.read_text(encoding="utf-8"))
    names = [b["name"] for b in c.bodies]
    assert names == ["Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn", "Uranus",
                     "Neptune"]
    assert all(b["orbits"] == "Sun" and b["type"] == "planet" for b in c.bodies)
    for name in names:
        radii = {e["quantity"]: e for e in c.entries if e["body"] == name}
        assert set(radii) == {"radius", "equatorial_radius", "polar_radius"}, name
        assert all(e["unit"] == "km" and e["error"] for e in radii.values()), name
        # An oblate planet: pole to centre no longer than the mean, the mean no longer than
        # the equator.
        assert (radii["polar_radius"]["value"] <= radii["radius"]["value"]
                <= radii["equatorial_radius"]["value"]), name


def test_the_iau_nominal_radii_are_the_ones_listed():
    # IAU 2015 Resolution B3's nominal Jupiter radii are the report's own values, and its
    # Earth radii round them: the units the NASA Exoplanet Archive gives radii in.
    c = parse(SOURCE.read_text(encoding="utf-8"))
    value = {(e["body"], e["quantity"]): e["value"] for e in c.entries}
    assert value["Jupiter", "equatorial_radius"] == 71492
    assert value["Jupiter", "polar_radius"] == 66854
    assert round(value["Earth", "equatorial_radius"], 1) == 6378.1
    assert round(value["Earth", "polar_radius"], 1) == 6356.8
