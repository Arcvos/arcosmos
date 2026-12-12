"""The literature compilation's file checks (sources/literature.py), and the file itself."""

import pytest

from arcosmos_ingest.releases import IngestError
from arcosmos_ingest.sources.literature import SOURCE, UNITS, parse

STAR = '''
[[star]]
name = "V* VY CMa"
aliases = ["Example Star"]

  [[star.values]]
  quantity = "angular_diameter_limb_darkened"
  value = 11.3
  error = 0.3
  unit = "mas"
  basis = "Rosseland-mean photospheric diameter, VLTI/AMBER, K band"
  bibcode = "2012A&A...540L..12W"

  [[star.values]]
  quantity = "distance"
  value = 1.17
  error_plus = 0.08
  error_minus = 0.07
  unit = "kpc"
  basis = "mean of two maser parallaxes"
  bibcode = "2012A&A...540L..12W"
  note = "Choi et al. 2008 and Zhang et al. 2012."
'''


def test_reads_values_and_aliases():
    c = parse(STAR)
    assert c.aliases == [{"star": "V* VY CMa", "alias": "Example Star", "display": False}]
    diameter, distance = c.entries
    assert diameter == {
        "star": "V* VY CMa", "quantity": "angular_diameter_limb_darkened", "value": 11.3,
        "error": 0.3, "error_plus": None, "error_minus": None, "unit": "mas",
        "basis": "Rosseland-mean photospheric diameter, VLTI/AMBER, K band",
        "bibcode": "2012A&A...540L..12W", "note": None,
    }
    assert (distance["error"], distance["error_plus"], distance["error_minus"]) == (None, 0.08, 0.07)
    assert distance["note"] == "Choi et al. 2008 and Zhang et al. 2012."


@pytest.mark.parametrize("change, message", [
    (('quantity = "distance"', 'quantity = "size"'), "unknown quantity 'size'"),
    (('unit = "kpc"', 'unit = "ly"'), "distance is written in pc or kpc, not 'ly'"),
    (("value = 11.3", "value = -11.3"), "value must be positive"),
    (("value = 11.3", 'value = "11.3"'), "value must be a number"),
    (("error = 0.3", "error = 0"), "error must be positive"),
    (("error_minus = 0.07\n", ""), "error_plus and error_minus go together"),
    (("error = 0.3", "error = 0.3\n  error_plus = 0.1\n  error_minus = 0.1"), "not both"),
    (('bibcode = "2012A&A...540L..12W"\n\n', 'bibcode = "Wittkowski 2012"\n\n'),
     "isn't an ADS bibcode"),
    (('  basis = "mean of two maser parallaxes"\n', ""), "basis must be non-empty text"),
    (('  note = "Choi', '  notes = "Choi'), "unknown keys ['notes']"),
])
def test_rejects_a_malformed_value(change, message):
    old, new = change
    assert old in STAR
    with pytest.raises(IngestError, match=message.replace("(", r"\(").replace(")", r"\)")
                       .replace("[", r"\[").replace("]", r"\]")):
        parse(STAR.replace(old, new, 1))


def test_rejects_repeated_stars_and_aliases():
    with pytest.raises(IngestError, match="listed twice"):
        parse(STAR + STAR)
    other = STAR.replace("V* VY CMa", "V* NML Cyg").replace("Example Star", "example  STAR")
    with pytest.raises(IngestError, match="'example  STAR' is also V\\* VY CMa's name or alias"):
        parse(STAR + other)


def test_a_display_name_comes_first_and_counts_as_a_name():
    named = STAR.replace('aliases = ["Example Star"]',
                         'display_name = "Vy Canis"\naliases = ["Example Star"]')
    assert parse(named).aliases == [
        {"star": "V* VY CMa", "alias": "Vy Canis", "display": True},
        {"star": "V* VY CMa", "alias": "Example Star", "display": False},
    ]
    # The alias repeats the display name, ignoring case.
    with pytest.raises(IngestError, match="'Example Star' is also V\\* VY CMa's name or alias"):
        parse(named.replace('"Vy Canis"', '"example star"'))


def test_signed_quantities_may_be_negative():
    log_l = STAR.replace('quantity = "distance"', 'quantity = "log_luminosity"') \
        .replace('unit = "kpc"', 'unit = "log10(L_sun)"').replace("value = 1.17", "value = -0.5")
    assert parse(log_l).entries[1]["value"] == -0.5


PREPRINT = "2026arXiv260931362S"


def value(quantity: str, number: float, unit: str, bibcode: str) -> str:
    return f'''
  [[star.values]]
  quantity = "{quantity}"
  value = {number}
  unit = "{unit}"
  basis = "a method"
  bibcode = "{bibcode}"
'''


def test_a_preprint_comes_after_the_published_values_of_its_kind():
    published = value("parallax", 0.83, "mas", "2012ApJ...744...23Z")
    preprint = value("parallax", 0.9, "mas", PREPRINT)
    assert len(parse(STAR + published + preprint).entries) == 4
    with pytest.raises(IngestError, match=f"the preprint {PREPRINT}'s distance is listed before "
                                          "2012ApJ...744...23Z's"):
        parse(STAR + preprint + published)
    # The first published value of the kind is the curated distance, so a preprint parallax
    # listed before it fails too: a parallax and a distance are one kind.
    with pytest.raises(IngestError, match="distance is listed before 2012A&A...540L..12W's"):
        parse(STAR.replace('  [[star.values]]\n  quantity = "distance"',
                           preprint + '\n  [[star.values]]\n  quantity = "distance"'))


def test_a_luminosity_is_placed_as_a_pair_only_with_its_papers_temperature():
    published = (value("log_luminosity", 5.64, "log10(L_sun)", "2012ApJ...760...65F")
                 + value("effective_temperature", 3200, "K", "2012ApJ...760...65F"))
    lone = value("luminosity", 630000, "L_sun", "2020AJ....160..145H")
    pair = (value("luminosity", 321000, "L_sun", PREPRINT)
            + value("effective_temperature", 3200, "K", PREPRINT))
    # A preprint's pair after the published pair, or a published luminosity without its
    # temperature after the preprint's pair: either is fine.
    parse(STAR + published + pair + lone)
    with pytest.raises(IngestError, match="luminosity and temperature is listed before"):
        parse(STAR + pair + published)
    # A preprint's luminosity without a temperature is no pair, and may go anywhere.
    parse(STAR + value("luminosity", 321000, "L_sun", PREPRINT) + published)
    # Kinds no choice is made among (a uniform disk) may too.
    parse(STAR + value("angular_diameter_uniform_disk", 18.7, "mas", PREPRINT)
          + value("angular_diameter_uniform_disk", 18.7, "mas", "2004ApJ...605..436M"))


def test_the_compilation_itself_is_valid():
    c = parse(SOURCE.read_text(encoding="utf-8"))
    assert c.entries, "the compilation has no values"
    assert {e["quantity"] for e in c.entries} <= set(UNITS)
