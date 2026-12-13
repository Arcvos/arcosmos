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
        "note": None, "reference": None, "url": None,
    }]


@pytest.mark.parametrize("change, problem", [
    (('type = "planet"', 'type = "moon"'), "unknown type 'moon'"),
    (('orbits = "Sun"', 'orbits = "jupiter"'), "orbits itself"),
    (('orbits = "Sun"\n', ''), "a planet must name what it orbits"),
    (('orbits = "Sun"', 'orbits = ""'), "orbits must be non-empty text"),
    (('unit = "km"', 'unit = "R_earth"'), "equatorial_radius is written in km"),
    (('quantity = "equatorial_radius"', 'quantity = "mass"'), "unknown quantity 'mass'"),
    (('value = 71492', 'value = -71492'), "value must be positive"),
    (('bibcode = "2018CeMDA.130...22A"', 'bibcode = "Archinal 2018"'), "isn't an ADS bibcode"),
])
def test_rejects_a_bad_body_or_value(change, problem):
    with pytest.raises(IngestError, match=problem):
        parse(BODY.replace(*change))


SUN = '''
[[body]]
name = "Sun"
type = "star"

  [[body.values]]
  quantity = "effective_temperature"
  value = 5772
  unit = "K"
  basis = "Nominal solar effective temperature"
  bibcode = "2016AJ....152...41P"
'''

ORBIT = '''
  [[body.values]]
  quantity = "eccentricity"
  value = 0.04838624
  basis = "Eccentricity of the orbit at J2000"
  reference = "JPL Solar System Dynamics, Approximate Positions of the Planets"
  url = "https://ssd.jpl.nasa.gov/planets/approx_pos.html"
'''


def test_reads_a_star_that_orbits_nothing():
    c = parse(SUN)
    assert c.bodies == [{"name": "Sun", "type": "star", "orbits": None}]
    assert c.entries[0]["unit"] == "K"


def test_reads_a_value_from_a_page_with_no_bibcode_and_no_unit():
    c = parse(BODY + ORBIT)
    assert c.entries[1] == {
        "body": "Jupiter", "quantity": "eccentricity", "value": 0.04838624, "error": None,
        "error_plus": None, "error_minus": None, "unit": None,
        "basis": "Eccentricity of the orbit at J2000", "bibcode": None, "note": None,
        "reference": "JPL Solar System Dynamics, Approximate Positions of the Planets",
        "url": "https://ssd.jpl.nasa.gov/planets/approx_pos.html",
    }


@pytest.mark.parametrize("change, problem", [
    (('basis = "Eccentricity', 'unit = "AU"\n  basis = "Eccentricity'), "dimensionless, so give no unit"),
    (('url = "https://ssd', 'url = "http://ssd'), "isn't an https address"),
    (('  url = "https://ssd.jpl.nasa.gov/planets/approx_pos.html"\n', ''), "url must be non-empty text"),
    (('  reference = "JPL', '  bibcode = "2018CeMDA.130...22A"\n  reference = "JPL'), "not both"),
])
def test_rejects_a_bad_page_reference_or_unit(change, problem):
    with pytest.raises(IngestError, match=problem):
        parse(BODY + ORBIT.replace(*change))


def test_rejects_a_body_listed_twice():
    with pytest.raises(IngestError, match="listed twice"):
        parse(BODY + BODY.split("\n  [[body.values]]")[0].replace("Jupiter", "JUPITER"))


PLANETS = ["Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune"]


def test_the_file_is_valid_and_each_planet_has_its_three_radii():
    c = parse(SOURCE.read_text(encoding="utf-8"))
    assert [b["name"] for b in c.bodies] == ["Sun", *PLANETS]
    assert c.bodies[0] == {"name": "Sun", "type": "star", "orbits": None}
    assert all(b["orbits"] == "Sun" and b["type"] == "planet" for b in c.bodies[1:])
    for name in PLANETS:
        radii = {e["quantity"]: e for e in c.entries
                 if e["body"] == name and e["quantity"].endswith("radius")}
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


def test_each_planet_has_its_orbit_from_jpl_and_the_sun_its_nominal_values():
    c = parse(SOURCE.read_text(encoding="utf-8"))
    orbit = {"semi_major_axis": "AU", "eccentricity": None, "orbital_period": "yr"}
    a = {}
    for name in PLANETS:
        values = {e["quantity"]: e for e in c.entries if e["body"] == name and e["quantity"] in orbit}
        assert set(values) == set(orbit), name
        for quantity, e in values.items():
            assert e["unit"] == orbit[quantity] and e["bibcode"] is None, (name, quantity)
            assert e["url"].startswith("https://ssd.jpl.nasa.gov/planets/"), (name, quantity)
        a[name] = values["semi_major_axis"]["value"]
        # Kepler's third law, with the Sun's mass alone: a^3 / P^2 is 1 au^3 / yr^2 to
        # within the planet's own mass (Jupiter's is a thousandth of the Sun's).
        ratio = a[name] ** 3 / values["orbital_period"]["value"] ** 2
        assert abs(ratio - 1) < 2e-3, (name, ratio)
        assert 0 < values["eccentricity"]["value"] < 0.21, name
    assert list(a.values()) == sorted(a.values())
    assert a["Earth"] == 1.00000261  # the Earth-Moon barycenter's, as JPL prints it
    sun = {e["quantity"]: (e["value"], e["unit"]) for e in c.entries if e["body"] == "Sun"}
    assert sun == {"luminosity": (3.828e26, "W"), "effective_temperature": (5772, "K")}
