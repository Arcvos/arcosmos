"""The curated names' file checks (sources/names.py), and the file itself."""

import pytest

from arcosmos_ingest.releases import IngestError
from arcosmos_ingest.sources.names import SOURCE, parse

OBJECT = '''
[[object]]
name = "NGC 6611"
display_name = "Eagle Nebula"
aliases = ["Star Queen Nebula"]
'''


def test_reads_names_display_first():
    assert parse(OBJECT) == [
        {"object": "NGC 6611", "name": "Eagle Nebula", "display": True,
         "object_type": None},
        {"object": "NGC 6611", "name": "Star Queen Nebula", "display": False,
         "object_type": None},
    ]
    assert parse('[[object]]\nname = "HD 140283"\naliases = ["Methuselah Star"]\n') == [
        {"object": "HD 140283", "name": "Methuselah Star", "display": False,
         "object_type": None}]


def test_an_entry_may_set_its_type():
    rows = parse(OBJECT + 'object_type = "nebula"\n')
    assert {r["object_type"] for r in rows} == {"nebula"}
    with pytest.raises(IngestError, match="unknown object_type 'quasar'"):
        parse(OBJECT + 'object_type = "quasar"\n')


@pytest.mark.parametrize("change, message", [
    (('name = "NGC 6611"', 'name = ""'), "name must be non-empty text"),
    (('aliases = ["Star Queen Nebula"]', 'aliases = "Star Queen Nebula"'),
     "aliases must be a list of names"),
    (('aliases = ["Star Queen Nebula"]', 'aliases = [""]'), "alias must be non-empty text"),
    (('display_name = "Eagle Nebula"', 'display_name = 16'), "display_name must be non-empty"),
    (('display_name', 'canonical_name'), r"unknown keys \['canonical_name'\]"),
])
def test_rejects_a_malformed_entry(change, message):
    old, new = change
    assert old in OBJECT
    with pytest.raises(IngestError, match=message):
        parse(OBJECT.replace(old, new, 1))


def test_an_entry_names_its_object():
    with pytest.raises(IngestError, match="neither a display_name nor aliases"):
        parse('[[object]]\nname = "NGC 6611"\n')
    with pytest.raises(IngestError, match=r"unknown top-level keys \['star'\]"):
        parse('[[star]]\nname = "NGC 6611"\naliases = ["Eagle"]\n')


def test_rejects_an_object_or_a_name_given_twice():
    with pytest.raises(IngestError, match="listed twice"):
        parse(OBJECT + OBJECT.replace("Eagle Nebula", "Other").replace("Star Queen", "Else"))
    # Another object's alias, ignoring case and spacing.
    other = '[[object]]\nname = "NGC 6523"\naliases = ["eagle  NEBULA"]\n'
    with pytest.raises(IngestError, match="'eagle  NEBULA' is also NGC 6611's name or alias"):
        parse(OBJECT + other)
    # An alias repeating the object's own display name.
    with pytest.raises(IngestError, match="'Eagle nebula' is also NGC 6611's"):
        parse(OBJECT.replace('"Star Queen Nebula"', '"Eagle nebula"'))


def test_the_file_itself_is_valid():
    rows = parse(SOURCE.read_text(encoding="utf-8"))
    displayed = [r["object"] for r in rows if r["display"]]
    assert len(displayed) == len(set(displayed)), "an object with two display names"
    # The stars whose names moved here from the literature compilation.
    names = {r["name"] for r in rows}
    assert {"Garnet Star", "Stephenson 2-18", "Lalande 21185", "Tabby's Star"} <= names
