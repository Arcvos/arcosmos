"""The literature compilation: values for well-known stars, copied by hand from papers.

The hosted catalogs miss some of the stars people look up most. Some red supergiants have
diameters measured in papers JMDC doesn't hold (VY CMa). Some have parallaxes too poor to
give a distance (mu Cep). Some have a size only ever inferred from a luminosity and a
temperature (Stephenson 2-18). ingest/curated/literature.toml holds those values, one per
published measurement, each with the bibcode of the paper it was copied from. The names
people search for the stars by are in the curated names (names.py, ingest/curated/names.toml),
with every other object's.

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

STAR_KEYS = {"name", "values"}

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


@dataclass(frozen=True)
class Compilation:
    entries: list[dict[str, Any]]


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
    names: set[str] = set()
    for i, star in enumerate(stars, start=1):
        where = f"star {i}"
        if unknown := set(star) - STAR_KEYS:
            raise IngestError(f"{where}: unknown keys {sorted(unknown)}")
        name = text(where, "name", star.get("name"), required=True)
        where = f"star {i} ({name})"
        if name in names:
            raise IngestError(f"{where}: listed twice")
        names.add(name)

        values = star.get("values", [])
        if not isinstance(values, list):
            raise IngestError(f"{where}: values must be an array of tables ([[star.values]])")
        if not values:
            raise IngestError(f"{where}: has no values (a star's names go in names.toml)")
        star_entries = [{"star": name, **parse_value(f"{where}, value {j}", v, UNITS, SIGNED)}
                        for j, v in enumerate(values, start=1)]
        check_preprints(where, star_entries)
        entries.extend(star_entries)
    return Compilation(entries)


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
        return Snapshot(release_identifier=identifier, content_sha256=content_sha256(files),
                        source_url=SOURCE_URL, retrieved_at=retrieved, files=files,
                        metadata={"stars": len({e["star"] for e in compilation.entries}),
                                  "entries": len(compilation.entries)})

    def load(self, conn: psycopg.Connection, snapshot: Snapshot,
             suffix: str) -> list[LoadedTable]:
        source = snapshot.files[0].path
        compilation = parse(source.read_text(encoding="utf-8"))
        converted = source.with_name("entries.load.csv")
        try:
            write_csv(converted, ENTRY_COLUMNS, compilation.entries)
            table_columns = columns(ENTRY_COLUMNS)
            physical = f"entries_{suffix}"
            count = load_csv(conn, self.pg_schema, physical, table_columns, converted,
                             indexed=("star",))
        finally:
            converted.unlink(missing_ok=True)
        return [LoadedTable("entries", physical, table_columns, count, source_file=SOURCE.name)]

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]:
        expected = snapshot.metadata["entries"]
        return [f"{t.name} loaded {t.row_count} rows; the file has {expected}"
                for t in tables if t.row_count != expected]

    def after_publish(self, cfg: Config, conn: psycopg.Connection, release_id: int,
                      snapshot: Snapshot) -> None:
        """Drop the view of names, which releases before 2026-12-17 had (now names.toml's).

        Publishing replaces only the views a release has, so `literature.aliases` would
        otherwise go on naming the last release that had it. Its tables stay with their
        releases.
        """
        conn.execute("drop view if exists literature.aliases")


JOB = LiteratureJob()
