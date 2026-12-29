"""Arcosmos's curated names: the names people know objects by, where SIMBAD lacks them or
canonical naming would pass them over.

SIMBAD names most objects as people do, and resolution and canonical naming read its names.
Some well-known names it lacks ("Tabby's Star"), keeps only hidden ("Eskimo Nebula") or
writes otherwise (Lalande 21185, SIMBAD's LAL 21185). And canonical naming, which takes the
shortest of an object's proper names, sometimes passes over the name the object is best
known by: M 16 would be "Star Queen", not the Eagle Nebula. ingest/curated/names.toml holds
those names, one object each, so that a well-known name is settled by hand rather than by
another ranking rule.

An object is named by `name`, an identifier of it (usually SIMBAD's) that names no other
object once normalized. It may have a `display_name`, which identity sync makes its
canonical name, and `aliases`, which resolve to it without renaming it. Both resolve. An
entry may also set its `object_type`, for the rare object whose SIMBAD type says only how it
was seen (Sgr A*, an X-ray source).

The file is the catalog's source and is reviewed like code. A release is the file as it
stands: its identifier is the date and the start of the file's checksum, so an unchanged
file is skipped and a changed one is a new release. Loading checks the file's shape and
that no name is given twice; identity sync (identity._link_names) checks each name against
the objects it links to and logs what it can't link or what it takes from another object.
"""

from __future__ import annotations

import hashlib
import logging
import tomllib
from datetime import UTC, datetime
from typing import Any

import psycopg

from ..config import INGEST_ROOT, Config
from ..pgload import load_csv
from ..pipeline import LoadedTable, Snapshot, SnapshotFile, content_sha256
from ..releases import CatalogInfo, IngestError
from .curated import columns, text, write_csv

log = logging.getLogger(__name__)

SOURCE = INGEST_ROOT / "curated" / "names.toml"
# Where the file comes from: this repository, not an upstream download.
SOURCE_URL = "repo:ingest/curated/names.toml"

CATALOG = CatalogInfo(
    id="names",
    name="Arcosmos curated names",
    provider="Arcosmos",
    hosting_tier="hosted",
    description=(
        "Names people know objects by that SIMBAD lacks, keeps hidden or writes otherwise "
        "(Tabby's Star, the Eskimo Nebula, Lalande 21185), and the name each of some objects is "
        "shown by where Arcosmos would otherwise choose a lesser one (the Eagle Nebula, not Star "
        "Queen). Chosen by hand."
    ),
    citation=("Compiled by Arcosmos. Some star names are from the IAU Catalog of Star Names "
              "(IAU Working Group on Star Names)."),
)

OBJECT_KEYS = {"name", "display_name", "aliases", "object_type"}
# astronomical_objects' types (its check constraint, db/migrations/0004).
OBJECT_TYPES = {"star", "brown_dwarf", "multiple_star", "planet", "star_cluster",
                "stellar_association", "nebula", "galaxy", "galaxy_group", "galaxy_cluster",
                "black_hole", "transient"}

ENTRY_COLUMNS = [
    ("object", "text", None, "The object, by an identifier of it that names no other object "
     "once normalized: the identifier identity sync links it by, usually SIMBAD's."),
    ("name", "text", None, "A name the object is known by: its display name, or an alias."),
    ("display", "boolean", None, "True for the object's display name, which identity sync makes "
     "its canonical name; false for an alias, which only resolves to it."),
    ("object_type", "text", None, "The object's Arcosmos type, set by hand where SIMBAD's main type "
     "says only how it was seen; null for the rest. The same on each of the object's names."),
]


def name_key(name: str) -> str:
    """A name as the file's own duplicate check compares it: case and spacing aside. Identity
    sync compares names as normalize_identifier writes them, which also folds punctuation,
    Greek letters and constellation names."""
    return " ".join(name.lower().split())


def parse(source: str) -> list[dict[str, Any]]:
    """Read and check the file: one row per name, display names first. Raises IngestError
    naming the first problem."""
    try:
        data = tomllib.loads(source)
    except tomllib.TOMLDecodeError as exc:
        raise IngestError(f"{SOURCE.name} isn't valid TOML: {exc}") from exc
    if set(data) - {"object"}:
        raise IngestError(f"{SOURCE.name}: unknown top-level keys {sorted(set(data) - {'object'})}")
    objects = data.get("object", [])
    if not isinstance(objects, list):
        raise IngestError(f"{SOURCE.name}: `object` must be an array of tables ([[object]])")

    rows: list[dict[str, Any]] = []
    listed: set[str] = set()
    owners: dict[str, str] = {}
    for i, entry in enumerate(objects, start=1):
        where = f"object {i}"
        if not isinstance(entry, dict):
            raise IngestError(f"{where}: must be a table")
        if unknown := set(entry) - OBJECT_KEYS:
            raise IngestError(f"{where}: unknown keys {sorted(unknown)}")
        obj = text(where, "name", entry.get("name"), required=True)
        where = f"object {i} ({obj})"
        if name_key(obj) in listed:
            raise IngestError(f"{where}: listed twice")
        listed.add(name_key(obj))

        object_type = text(where, "object_type", entry.get("object_type"), required=False)
        if object_type is not None and object_type not in OBJECT_TYPES:
            raise IngestError(f"{where}: unknown object_type {object_type!r}; expected one of "
                              f"{', '.join(sorted(OBJECT_TYPES))}")

        aliases = entry.get("aliases", [])
        if not isinstance(aliases, list):
            raise IngestError(f"{where}: aliases must be a list of names")
        given = [(a, False) for a in aliases]
        if "display_name" in entry:
            given.insert(0, (entry["display_name"], True))
        if not given:
            raise IngestError(f"{where}: has neither a display_name nor aliases")
        for name, display in given:
            name = text(where, "display_name" if display else "alias", name, required=True)
            key = name_key(name)
            if key in owners:
                raise IngestError(f"{where}: {name!r} is also {owners[key]}'s name or alias")
            owners[key] = obj
            rows.append({"object": obj, "name": name, "display": display,
                         "object_type": object_type})
    return rows


class NamesJob:
    catalog = CATALOG
    pg_schema = "names"
    schema_version = 2  # 2: object_type

    def snapshot(self, cfg: Config, conn: psycopg.Connection, *, release: str | None,
                 refresh: bool) -> Snapshot:
        data = SOURCE.read_bytes()
        rows = parse(data.decode("utf-8"))  # a malformed file stops here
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
                        metadata={"objects": len({r["object"] for r in rows}),
                                  "entries": len(rows),
                                  "display_names": sum(r["display"] for r in rows)})

    def load(self, conn: psycopg.Connection, snapshot: Snapshot,
             suffix: str) -> list[LoadedTable]:
        source = snapshot.files[0].path
        rows = parse(source.read_text(encoding="utf-8"))
        converted = source.with_name("entries.load.csv")
        try:
            write_csv(converted, ENTRY_COLUMNS, rows)
            table_columns = columns(ENTRY_COLUMNS)
            physical = f"entries_{suffix}"
            count = load_csv(conn, self.pg_schema, physical, table_columns, converted,
                             indexed=("object",))
        finally:
            converted.unlink(missing_ok=True)
        return [LoadedTable("entries", physical, table_columns, count, source_file=SOURCE.name)]

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]:
        expected = snapshot.metadata["entries"]
        return [f"{t.name} loaded {t.row_count} rows; the file has {expected}"
                for t in tables if t.row_count != expected]


JOB = NamesJob()
