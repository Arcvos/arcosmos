"""The Solar System compilation: the Sun's planets, with values copied by hand from papers.

No hosted catalog lists the planets: SIMBAD leaves out the Solar System, and the NASA
Exoplanet Archive lists planets of other stars. ingest/curated/solar_system.toml names each
body, what it is and what it orbits, with its values, one per published measurement, each
with the bibcode of the paper it was copied from, or the address of the page (JPL's) where
it has none. So far the planets' radii, from the IAU's working group on cartographic
coordinates (Archinal et al. 2018), their orbits' semi-major axes, eccentricities and
periods, from JPL's Solar System Dynamics group, and the Sun's nominal luminosity and
temperature (IAU 2015 Resolution B3).

Identity sync gives each body that orbits another an object of its own
(identity._sync_solar_system), since no other catalog has one to link to. A body that orbits
nothing, the Sun, is another catalog's object (CNS5's), and the sync links it by name.

The file is reviewed like code, and a release is the file as it stands, as for the
literature compilation (literature.py), whose checks of each value it shares (curated.py).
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

SOURCE = INGEST_ROOT / "curated" / "solar_system.toml"
SOURCE_URL = "repo:ingest/curated/solar_system.toml"

CATALOG = CatalogInfo(
    id="solar-system",
    name="Arcosmos Solar System compilation",
    provider="Arcosmos, from the publications cited for each value",
    hosting_tier="hosted",
    description=(
        "The Sun's planets, which the other hosted catalogs don't list, with values copied by "
        "hand from the publication each reference names: their mean, equatorial and polar "
        "radii, from the IAU Working Group on Cartographic Coordinates and Rotational Elements "
        "(Archinal et al. 2018); their orbits' semi-major axes, eccentricities and sidereal "
        "periods, from JPL's Solar System Dynamics group; and the Sun's nominal luminosity and "
        "effective temperature (IAU 2015 Resolution B3, Prsa et al. 2016)."
    ),
    citation="Compiled by Arcosmos. Cite the publication given for each value.",
)

# What a body may be: its object's type.
TYPES = {"planet", "star"}
# Each quantity, with the units it may be written in, kept as the source gives it. A
# quantity with no units is dimensionless, and its values give none.
UNITS: dict[str, tuple[str, ...]] = {
    "radius": ("km",),
    "equatorial_radius": ("km",),
    "polar_radius": ("km",),
    "semi_major_axis": ("AU",),
    "eccentricity": (),
    "orbital_period": ("yr",),
    "luminosity": ("W",),
    "effective_temperature": ("K",),
}

BODY_KEYS = {"name", "type", "orbits", "values"}

BODY_COLUMNS = [
    ("name", "text", None, "The body's name, which identity sync gives its object."),
    ("type", "text", None, "What it is, as an object type: planet or star."),
    ("orbits", "text", None, "The body it orbits, by name: Sun, or another body of the file. "
     "Empty for the Sun, which is another catalog's object."),
]
ENTRY_COLUMNS = [
    ("body", "text", None, "The body, as in bodies."),
    ("quantity", "text", None, "What the value is: radius (the mean radius), equatorial_radius, "
     "polar_radius, semi_major_axis, eccentricity, orbital_period, luminosity or "
     "effective_temperature."),
    *ENTRY_VALUE_COLUMNS,
    ("unit", "text", None, "km, AU, yr, W or K; empty for an eccentricity."),
    ("basis", "text", None, "What exactly the value is: which radius, at which level; which "
     "orbital element, at which epoch."),
    ("bibcode", "text", None, "The ADS bibcode of the publication the value was copied from, "
     "if it has one."),
    ("note", "text", None, "What the publication says of it: its reference surface, whether "
     "it's recommended or given for comparison, what it's fitted over."),
    ("reference", "text", None, "The source's citation, for a value with no bibcode."),
    ("url", "text", None, "The source's address, for a value with no bibcode."),
]


@dataclass(frozen=True)
class Compilation:
    bodies: list[dict[str, str]]
    entries: list[dict[str, Any]]


def parse(source: str) -> Compilation:
    """Read and check the compilation. Raises IngestError naming the first problem."""
    try:
        data = tomllib.loads(source)
    except tomllib.TOMLDecodeError as exc:
        raise IngestError(f"{SOURCE.name} isn't valid TOML: {exc}") from exc
    if set(data) - {"body"}:
        raise IngestError(f"{SOURCE.name}: unknown top-level keys {sorted(set(data) - {'body'})}")
    bodies_in = data.get("body", [])
    if not isinstance(bodies_in, list):
        raise IngestError(f"{SOURCE.name}: `body` must be an array of tables ([[body]])")

    bodies: list[dict[str, str]] = []
    entries: list[dict[str, Any]] = []
    keys: dict[str, str] = {}
    for i, body in enumerate(bodies_in, start=1):
        where = f"body {i}"
        if unknown := set(body) - BODY_KEYS:
            raise IngestError(f"{where}: unknown keys {sorted(unknown)}")
        name = text(where, "name", body.get("name"), required=True)
        where = f"body {i} ({name})"
        key = " ".join(name.lower().split())
        if key in keys:
            raise IngestError(f"{where}: listed twice")
        keys[key] = name
        kind = text(where, "type", body.get("type"), required=True)
        if kind not in TYPES:
            raise IngestError(f"{where}: unknown type {kind!r}; expected one of "
                              f"{', '.join(sorted(TYPES))}")
        # A body that orbits nothing (the Sun) is another catalog's object, linked by name.
        orbits = text(where, "orbits", body.get("orbits"), required=False)
        if orbits is None and kind != "star":
            raise IngestError(f"{where}: a {kind} must name what it orbits")
        if orbits is not None and " ".join(orbits.lower().split()) == key:
            raise IngestError(f"{where}: orbits itself")
        bodies.append({"name": name, "type": kind, "orbits": orbits})

        values = body.get("values", [])
        if not isinstance(values, list):
            raise IngestError(f"{where}: values must be an array of tables ([[body.values]])")
        for j, v in enumerate(values, start=1):
            entries.append({"body": name,
                            **parse_value(f"{where}, value {j}", v, UNITS, links=True)})
    return Compilation(bodies, entries)


class SolarSystemJob:
    catalog = CATALOG
    pg_schema = "solar_system"
    # 2: a body may orbit nothing (the Sun); entries gained reference and url.
    schema_version = 2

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
                        metadata={"bodies": len(compilation.bodies),
                                  "entries": len(compilation.entries)})

    def load(self, conn: psycopg.Connection, snapshot: Snapshot,
             suffix: str) -> list[LoadedTable]:
        source = snapshot.files[0].path
        compilation = parse(source.read_text(encoding="utf-8"))
        loaded = []
        for name, spec, rows, indexed in (
            ("bodies", BODY_COLUMNS, compilation.bodies, ("name",)),
            ("entries", ENTRY_COLUMNS, compilation.entries, ("body",)),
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
                name, physical, table_columns, count,
                source_file=SOURCE.name if name == "entries" else None))
        return loaded

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]:
        expected = {"bodies": snapshot.metadata["bodies"],
                    "entries": snapshot.metadata["entries"]}
        return [f"{t.name} loaded {t.row_count} rows; the file has {expected[t.name]}"
                for t in tables if t.row_count != expected[t.name]]


JOB = SolarSystemJob()
