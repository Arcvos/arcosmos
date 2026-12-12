"""The literature compilation: values for well-known stars, copied by hand from papers.

The hosted catalogs miss some of the stars people look up most. Some red supergiants have
diameters measured in papers JMDC doesn't hold (VY CMa). Some have parallaxes too poor to
give a distance (mu Cep). Some have a size only ever inferred from a luminosity and a
temperature (Stephenson 2-18). ingest/curated/literature.toml holds those values, one per
published measurement, each with the bibcode of the paper it was copied from, and the
names people search for the stars by. Some stars have only names: nearby stars best known
by a name SIMBAD spells otherwise (Lalande 21185, SIMBAD's LAL 21185).

The file is the catalog's source and is reviewed like code. A release is the file as it
stands: its identifier is the date and the start of the file's checksum, so an unchanged
file is skipped and a changed one is a new release. Loading checks every value (known
quantity, its unit, positive errors, a well-formed bibcode) and stops at the first problem.

Where papers disagree, the order of a star's values is the decision: the API takes the
first usable value of each kind, as the file's Precedence rules order them. Loading checks
the one rule a program can: a preprint comes after the published values of its kind.
"""

from __future__ import annotations

import hashlib
import logging
import tomllib
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import psycopg

from ..config import INGEST_ROOT, Config
from ..pgload import load_csv
from ..pipeline import LoadedTable, Snapshot, SnapshotFile, content_sha256
from ..releases import CatalogInfo, IngestError
from .curated import ENTRY_VALUE_COLUMNS, columns, parse_value, text, write_csv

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
        "association membership, effective temperatures, luminosities and published radii. "
        "It also gives some nearby stars the names they are best known by, where SIMBAD "
        "spells them otherwise (Lalande 21185, SIMBAD's LAL 21185)."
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

ENTRY_COLUMNS = [
    ("star", "text", None, "The star, as SIMBAD names it: the name identity sync links it by."),
    ("quantity", "text", None, "What the value is: angular_diameter_limb_darkened (limb-darkened "
     "or Rosseland), angular_diameter_uniform_disk, parallax, distance, effective_temperature, "
     "luminosity, log_luminosity or radius."),
    *ENTRY_VALUE_COLUMNS,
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


def parse(source: str) -> Compilation:
    """Read and check the compilation. Raises IngestError naming the first problem."""
    try:
        data = tomllib.loads(source)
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
        name = text(where, "name", star.get("name"), required=True)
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
            alias = text(where, "display_name" if display else "alias", alias, required=True)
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
        star_entries = [{"star": name, **parse_value(f"{where}, value {j}", v, UNITS, SIGNED)}
                        for j, v in enumerate(values, start=1)]
        check_preprints(where, star_entries)
        entries.extend(star_entries)
    return Compilation(entries, aliases)


# The kinds of value the API and the apps take the first usable one of (Precedence, in the
# file's header). A luminosity is one only with a temperature from its paper: the pair, placed
# where its luminosity is.
KINDS = {
    "angular_diameter_limb_darkened": "angular diameter",
    "parallax": "distance",
    "distance": "distance",
    "luminosity": "luminosity and temperature",
    "log_luminosity": "luminosity and temperature",
    "radius": "radius",
}


def is_preprint(bibcode: str) -> bool:
    """An arXiv preprint, as ADS writes its bibcode: 2026arXiv260931362S."""
    return bibcode[4:9] == "arXiv"


def check_preprints(where: str, values: list[dict[str, Any]]) -> None:
    """Precedence, rule 3: a star's preprint comes after every published value of its kind,
    so it can't lead when the values ahead of it turn out unusable."""
    with_temperature = {v["bibcode"] for v in values if v["quantity"] == "effective_temperature"}
    first_preprint: dict[str, str] = {}
    for v in values:
        kind = KINDS.get(v["quantity"])
        if kind is None or (kind == "luminosity and temperature"
                            and v["bibcode"] not in with_temperature):
            continue
        if is_preprint(v["bibcode"]):
            first_preprint.setdefault(kind, v["bibcode"])
        elif kind in first_preprint:
            raise IngestError(
                f"{where}: the preprint {first_preprint[kind]}'s {kind} is listed before "
                f"{v['bibcode']}'s; a preprint comes after every published value of its kind "
                f"(Precedence, rule 3)")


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
                write_csv(converted, spec, rows)
                table_columns = columns(spec)
                physical = f"{name}_{suffix}"
                count = load_csv(conn, self.pg_schema, physical, table_columns, converted,
                                 indexed=indexed)
            finally:
                converted.unlink(missing_ok=True)
            loaded.append(LoadedTable(
                name, physical, table_columns, count, allow_empty=name == "aliases",
                source_file=SOURCE.name if name == "entries" else None))
        return loaded

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]:
        expected = {"entries": snapshot.metadata["entries"],
                    "aliases": snapshot.metadata["aliases"]}
        return [f"{t.name} loaded {t.row_count} rows; the file has {expected[t.name]}"
                for t in tables if t.row_count != expected[t.name]]


JOB = LiteratureJob()
