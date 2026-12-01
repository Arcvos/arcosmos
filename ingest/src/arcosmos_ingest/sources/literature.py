"""The literature compilation: values for well-known stars, copied by hand from papers.

The hosted catalogs miss some of the stars people look up most. Some red supergiants have
diameters measured in papers JMDC doesn't hold (VY CMa). Some have parallaxes too poor to
give a distance (mu Cep). Some have a size only ever inferred from a luminosity and a
temperature (Stephenson 2-18). ingest/curated/literature.toml holds those values, one per
published measurement, each with the bibcode of the paper it was copied from, and the
names people search for the stars by.

The file is the catalog's source and is reviewed like code. A release is the file as it
stands: its identifier is the date and the start of the file's checksum, so an unchanged
file is skipped and a changed one is a new release. Loading checks every value (known
quantity, its unit, positive errors, a well-formed bibcode) and stops at the first problem.
"""

from __future__ import annotations

import csv
import hashlib
import logging
import math
import re
import tomllib
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import psycopg

from ..config import INGEST_ROOT, Config
from ..pgload import load_csv
from ..pipeline import LoadedTable, Snapshot, SnapshotFile, content_sha256
from ..releases import CatalogInfo, Column, IngestError

log = logging.getLogger(__name__)

SOURCE = INGEST_ROOT / "curated" / "literature.toml"
# Where the file comes from: this repository, not an upstream download.
SOURCE_URL = "repo:ingest/curated/literature.toml"

CATALOG = CatalogInfo(
    id="literature",
    name="Arcosmos literature compilation",
    provider="Arcosmos, from the publications cited for each value",
    hosting_tier="hosted",
    description=(
        "Values for well-known stars that the hosted catalogs miss or can't place, each "
        "copied by hand from the publication its reference names: measured angular "
        "diameters, parallaxes from radio interferometry, distances from cluster or "
        "association membership, effective temperatures, luminosities and published radii."
    ),
    citation="Compiled by Arcosmos. Cite the publication given for each value.",
)

# Each quantity the compilation may hold, with the units it may be written in. Values are
# kept in the unit the paper gives, as the other catalogs' are.
UNITS: dict[str, tuple[str, ...]] = {
    "angular_diameter_limb_darkened": ("mas",),
    "angular_diameter_uniform_disk": ("mas",),
    "parallax": ("mas",),
    "distance": ("pc", "kpc"),
    "effective_temperature": ("K",),
    "luminosity": ("L_sun",),
    "log_luminosity": ("log10(L_sun)",),
    "radius": ("R_sun",),
}
# A logarithm may be negative or zero; every other quantity here is positive.
SIGNED = {"log_luminosity"}

STAR_KEYS = {"name", "display_name", "aliases", "values"}
VALUE_KEYS = {"quantity", "value", "error", "error_plus", "error_minus", "unit", "basis",
              "bibcode", "note"}
# ADS bibcodes are 19 characters: year, journal, volume, qualifier, page, initial.
BIBCODE = re.compile(r"^\d{4}[A-Za-z&.]{5}[A-Za-z0-9.]{9}[A-Z.]$")

ENTRY_COLUMNS = [
    ("star", "text", None, "The star, as SIMBAD names it: the name identity sync links it by."),
    ("quantity", "text", None, "What the value is: angular_diameter_limb_darkened (limb-darkened "
     "or Rosseland), angular_diameter_uniform_disk, parallax, distance, effective_temperature, "
     "luminosity, log_luminosity or radius."),
    ("value", "double precision", None, "The value as the publication gives it, in `unit`."),
    ("error", "double precision", None, "Its one-sigma error, when symmetric."),
    ("error_plus", "double precision", None, "The upper side of an asymmetric error, positive."),
    ("error_minus", "double precision", None, "The lower side of an asymmetric error, positive."),
    ("unit", "text", None, "mas, pc, kpc, K, L_sun, log10(L_sun) or R_sun."),
    ("basis", "text", None, "How the value was obtained: instrument, band and method."),
    ("bibcode", "text", None, "The ADS bibcode of the publication the value was copied from."),
    ("note", "text", None, "Caveats, and for a luminosity or radius the distance it assumes."),
]
ALIAS_COLUMNS = [
    ("star", "text", None, "The star, as in entries."),
    ("alias", "text", None, "A name people search for the star by that SIMBAD doesn't list, "
     "or the name the star is displayed by."),
    ("display", "boolean", None, "True for the star's display name, which identity sync makes its "
     "canonical name; false for an alias, which only resolves to it."),
]


@dataclass(frozen=True)
class Compilation:
    entries: list[dict[str, Any]]
    aliases: list[dict[str, str]]


def _number(where: str, key: str, value: Any, *, positive: bool) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        raise IngestError(f"{where}: {key} must be a number, not {value!r}")
    if positive and value <= 0:
        raise IngestError(f"{where}: {key} must be positive, not {value!r}")
    return float(value)


def _text(where: str, key: str, value: Any, *, required: bool) -> str | None:
    if value is None and not required:
        return None
    if not isinstance(value, str) or not value.strip():
        raise IngestError(f"{where}: {key} must be non-empty text")
    return value.strip()


def parse(text: str) -> Compilation:
    """Read and check the compilation. Raises IngestError naming the first problem."""
    try:
        data = tomllib.loads(text)
    except tomllib.TOMLDecodeError as exc:
        raise IngestError(f"{SOURCE.name} isn't valid TOML: {exc}") from exc
    if set(data) - {"star"}:
        raise IngestError(f"{SOURCE.name}: unknown top-level keys {sorted(set(data) - {'star'})}")
    stars = data.get("star", [])
    if not isinstance(stars, list):
        raise IngestError(f"{SOURCE.name}: `star` must be an array of tables ([[star]])")

    entries: list[dict[str, Any]] = []
    aliases: list[dict[str, str]] = []
    names: set[str] = set()
    alias_keys: dict[str, str] = {}
    for i, star in enumerate(stars, start=1):
        where = f"star {i}"
        if unknown := set(star) - STAR_KEYS:
            raise IngestError(f"{where}: unknown keys {sorted(unknown)}")
        name = _text(where, "name", star.get("name"), required=True)
        where = f"star {i} ({name})"
        if name in names:
            raise IngestError(f"{where}: listed twice")
        names.add(name)

        star_aliases = star.get("aliases", [])
        if not isinstance(star_aliases, list):
            raise IngestError(f"{where}: aliases must be a list of names")
        names_given = [(a, False) for a in star_aliases]
        if "display_name" in star:
            names_given.insert(0, (star["display_name"], True))
        for alias, display in names_given:
            alias = _text(where, "display_name" if display else "alias", alias, required=True)
            key = " ".join(alias.lower().split())
            if key in alias_keys:
                raise IngestError(f"{where}: {alias!r} is also {alias_keys[key]}'s name or alias")
            alias_keys[key] = name
            aliases.append({"star": name, "alias": alias, "display": display})

        values = star.get("values", [])
        if not isinstance(values, list):
            raise IngestError(f"{where}: values must be an array of tables ([[star.values]])")
        if not values and not names_given:
            raise IngestError(f"{where}: has neither values nor names")
        for j, v in enumerate(values, start=1):
            at = f"{where}, value {j}"
            if unknown := set(v) - VALUE_KEYS:
                raise IngestError(f"{at}: unknown keys {sorted(unknown)}")
            quantity = _text(at, "quantity", v.get("quantity"), required=True)
            if quantity not in UNITS:
                raise IngestError(f"{at}: unknown quantity {quantity!r}; expected one of "
                                  f"{', '.join(UNITS)}")
            unit = _text(at, "unit", v.get("unit"), required=True)
            if unit not in UNITS[quantity]:
                raise IngestError(f"{at}: {quantity} is written in "
                                  f"{' or '.join(UNITS[quantity])}, not {unit!r}")
            value = _number(at, "value", v.get("value"), positive=quantity not in SIGNED)

            error = error_plus = error_minus = None
            if "error" in v:
                if "error_plus" in v or "error_minus" in v:
                    raise IngestError(f"{at}: give error, or error_plus and error_minus, "
                                      f"not both")
                error = _number(at, "error", v["error"], positive=True)
            elif "error_plus" in v or "error_minus" in v:
                if not ("error_plus" in v and "error_minus" in v):
                    raise IngestError(f"{at}: error_plus and error_minus go together")
                error_plus = _number(at, "error_plus", v["error_plus"], positive=True)
                error_minus = _number(at, "error_minus", v["error_minus"], positive=True)

            bibcode = _text(at, "bibcode", v.get("bibcode"), required=True)
            if not BIBCODE.match(bibcode):
                raise IngestError(f"{at}: {bibcode!r} isn't an ADS bibcode (19 characters, "
                                  f"such as 2012A&A...540L..12W)")
            entries.append({
                "star": name, "quantity": quantity, "value": value, "error": error,
                "error_plus": error_plus, "error_minus": error_minus, "unit": unit,
                "basis": _text(at, "basis", v.get("basis"), required=True),
                "bibcode": bibcode,
                "note": _text(at, "note", v.get("note"), required=False),
            })
    return Compilation(entries, aliases)


def _columns(spec: list[tuple[str, str, str | None, str]]) -> list[Column]:
    return [Column(name=name, ordinal=i, upstream_datatype=None, pg_type=pg_type, unit=unit,
                   ucd=None, description=description, documented=True)
            for i, (name, pg_type, unit, description) in enumerate(spec, start=1)]


def _write_csv(path: Path, columns: list[tuple[str, ...]], rows: list[dict[str, Any]]) -> None:
    names = [c[0] for c in columns]
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(names)
        for row in rows:
            # None is written as an empty unquoted field, which COPY loads as NULL.
            writer.writerow(["" if row[n] is None else repr(row[n]) if isinstance(row[n], float)
                             else row[n] for n in names])


class LiteratureJob:
    catalog = CATALOG
    pg_schema = "literature"
    schema_version = 1

    def snapshot(self, cfg: Config, conn: psycopg.Connection, *, release: str | None,
                 refresh: bool) -> Snapshot:
        data = SOURCE.read_bytes()
        compilation = parse(data.decode("utf-8"))  # a malformed file stops here
        digest = hashlib.sha256(data).hexdigest()
        identifier = release or f"{datetime.now(UTC).date().isoformat()}-{digest[:8]}"
        workdir = cfg.data_dir / "downloads" / self.catalog.id / identifier
        workdir.mkdir(parents=True, exist_ok=True)
        copy = workdir / SOURCE.name
        copy.write_bytes(data)
        retrieved = datetime.now(UTC)
        files = [SnapshotFile(name=SOURCE.name, path=copy, source_url=SOURCE_URL, sha256=digest,
                              bytes=len(data), retrieved_at=retrieved)]
        stars = len({e["star"] for e in compilation.entries} |
                    {a["star"] for a in compilation.aliases})
        return Snapshot(release_identifier=identifier, content_sha256=content_sha256(files),
                        source_url=SOURCE_URL, retrieved_at=retrieved, files=files,
                        metadata={"stars": stars, "entries": len(compilation.entries),
                                  "aliases": len(compilation.aliases)})

    def load(self, conn: psycopg.Connection, snapshot: Snapshot,
             suffix: str) -> list[LoadedTable]:
        source = snapshot.files[0].path
        compilation = parse(source.read_text(encoding="utf-8"))
        loaded = []
        for name, spec, rows, indexed in (
            ("entries", ENTRY_COLUMNS, compilation.entries, ("star",)),
            ("aliases", ALIAS_COLUMNS, compilation.aliases, ("star",)),
        ):
            converted = source.with_name(f"{name}.load.csv")
            try:
                _write_csv(converted, spec, rows)
                columns = _columns(spec)
                physical = f"{name}_{suffix}"
                count = load_csv(conn, self.pg_schema, physical, columns, converted,
                                 indexed=indexed)
            finally:
                converted.unlink(missing_ok=True)
            loaded.append(LoadedTable(
                name, physical, columns, count, allow_empty=name == "aliases",
                source_file=SOURCE.name if name == "entries" else None))
        return loaded

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]:
        expected = {"entries": snapshot.metadata["entries"],
                    "aliases": snapshot.metadata["aliases"]}
        return [f"{t.name} loaded {t.row_count} rows; the file has {expected[t.name]}"
                for t in tables if t.row_count != expected[t.name]]


JOB = LiteratureJob()
