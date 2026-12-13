"""What the hand-curated catalogs share: checking a value copied from a paper, and writing
rows for loading.

The literature compilation (literature.py) and the Solar System compilation
(solar_system.py) are TOML files in ingest/curated/, reviewed like code. Each value is one
published measurement, in the unit its paper gives, with its one-sigma error and the
bibcode of the paper it was copied from. parse_value checks one and stops at the first
problem.

A value with no ADS bibcode (a web page, such as JPL's) may instead name its source by a
`reference` and a `url`, where the compilation allows it (`links`). A dimensionless quantity
(an eccentricity) is listed with no units, and its values give none.
"""

from __future__ import annotations

import csv
import math
import re
from pathlib import Path
from typing import Any

from ..releases import Column, IngestError

VALUE_KEYS = {"quantity", "value", "error", "error_plus", "error_minus", "unit", "basis",
              "bibcode", "note"}
# A source with no bibcode, where the compilation allows one: its citation and address.
LINK_KEYS = {"reference", "url"}
# ADS bibcodes are 19 characters: year, journal, volume, qualifier, page, initial.
BIBCODE = re.compile(r"^\d{4}[A-Za-z&.]{5}[A-Za-z0-9.]{9}[A-Z.]$")

ENTRY_VALUE_COLUMNS = [
    ("value", "double precision", None, "The value as the publication gives it, in `unit`."),
    ("error", "double precision", None, "Its one-sigma error, when symmetric."),
    ("error_plus", "double precision", None, "The upper side of an asymmetric error, positive."),
    ("error_minus", "double precision", None, "The lower side of an asymmetric error, positive."),
]


def number(where: str, key: str, value: Any, *, positive: bool) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        raise IngestError(f"{where}: {key} must be a number, not {value!r}")
    if positive and value <= 0:
        raise IngestError(f"{where}: {key} must be positive, not {value!r}")
    return float(value)


def text(where: str, key: str, value: Any, *, required: bool) -> str | None:
    if value is None and not required:
        return None
    if not isinstance(value, str) or not value.strip():
        raise IngestError(f"{where}: {key} must be non-empty text")
    return value.strip()


def parse_value(at: str, v: dict[str, Any], units: dict[str, tuple[str, ...]],
                signed: set[str] | frozenset[str] = frozenset(), *,
                links: bool = False) -> dict[str, Any]:
    """One published value: its quantity and unit (from `units`; none for a quantity listed
    with no units), the value, its error (symmetric, or two positive sides), how it was
    obtained, the paper's bibcode and a note. Every quantity is positive except those in
    `signed`. With `links`, a value may name its source by `reference` and `url` instead of
    a bibcode, and the result carries both keys."""
    if unknown := set(v) - VALUE_KEYS - (LINK_KEYS if links else set()):
        raise IngestError(f"{at}: unknown keys {sorted(unknown)}")
    quantity = text(at, "quantity", v.get("quantity"), required=True)
    if quantity not in units:
        raise IngestError(f"{at}: unknown quantity {quantity!r}; expected one of "
                          f"{', '.join(units)}")
    if not units[quantity]:
        if "unit" in v:
            raise IngestError(f"{at}: {quantity} is dimensionless, so give no unit")
        unit = None
    else:
        unit = text(at, "unit", v.get("unit"), required=True)
        if unit not in units[quantity]:
            raise IngestError(f"{at}: {quantity} is written in "
                              f"{' or '.join(units[quantity])}, not {unit!r}")
    value = number(at, "value", v.get("value"), positive=quantity not in signed)

    error = error_plus = error_minus = None
    if "error" in v:
        if "error_plus" in v or "error_minus" in v:
            raise IngestError(f"{at}: give error, or error_plus and error_minus, not both")
        error = number(at, "error", v["error"], positive=True)
    elif "error_plus" in v or "error_minus" in v:
        if not ("error_plus" in v and "error_minus" in v):
            raise IngestError(f"{at}: error_plus and error_minus go together")
        error_plus = number(at, "error_plus", v["error_plus"], positive=True)
        error_minus = number(at, "error_minus", v["error_minus"], positive=True)

    bibcode = reference = url = None
    if links and ("reference" in v or "url" in v):
        if "bibcode" in v:
            raise IngestError(f"{at}: give a bibcode, or a reference and url, not both")
        reference = text(at, "reference", v.get("reference"), required=True)
        url = text(at, "url", v.get("url"), required=True)
        if not re.match(r"^https://[^\s]+$", url):
            raise IngestError(f"{at}: {url!r} isn't an https address")
    else:
        bibcode = text(at, "bibcode", v.get("bibcode"), required=True)
        if not BIBCODE.match(bibcode):
            raise IngestError(f"{at}: {bibcode!r} isn't an ADS bibcode (19 characters, "
                              f"such as 2012A&A...540L..12W)")
    return {
        "quantity": quantity, "value": value, "error": error, "error_plus": error_plus,
        "error_minus": error_minus, "unit": unit,
        "basis": text(at, "basis", v.get("basis"), required=True),
        "bibcode": bibcode,
        "note": text(at, "note", v.get("note"), required=False),
        **({"reference": reference, "url": url} if links else {}),
    }


def columns(spec: list[tuple[str, str, str | None, str]]) -> list[Column]:
    return [Column(name=name, ordinal=i, upstream_datatype=None, pg_type=pg_type, unit=unit,
                   ucd=None, description=description, documented=True)
            for i, (name, pg_type, unit, description) in enumerate(spec, start=1)]


def write_csv(path: Path, spec: list[tuple[str, ...]], rows: list[dict[str, Any]]) -> None:
    names = [c[0] for c in spec]
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(names)
        for row in rows:
            # None is written as an empty unquoted field, which COPY loads as NULL.
            writer.writerow(["" if row[n] is None else repr(row[n]) if isinstance(row[n], float)
                             else row[n] for n in names])
