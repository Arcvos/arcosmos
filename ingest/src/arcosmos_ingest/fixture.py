"""The fixture database: the few rows of the loaded database the API's integration tests need,
small enough to keep in the repo and load in CI (AGENTS.md, The fixture database).

`extract` reads the loaded database and writes db/fixture/catalogs.tar.xz: the rows
db/fixture/selection.toml chooses, of catalog releases only. It never reads an account, a key,
usage or anything else about a person, and writes nothing to the database.

`load` fills a database from that file the way an ingest does. Each catalog's tables are made
by its loader's own code, the curated catalogs and the nearby-stars table by running their
jobs, and everything derived (objects, identifiers, links, the name and sky indexes) by the
real identity sync. So the fixture holds only what upstream catalogs published, and the rest
can't drift from what the code does.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import logging
import lzma
import os
import tarfile
import tempfile
import tomllib
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import psycopg
from psycopg import sql
from psycopg.rows import dict_row

from . import gaia_release, identity, pipeline, releases
from .config import REPO_ROOT, Config, ingest_version
from .db import connect, migrate
from .pgload import load_csv, table_suffix
from .pipeline import LoadedTable
from .releases import CatalogInfo, Column, IngestError
from .sources import (cds_catalogs, gaia_dr4_candidates, literature, names,
                      nasa_exoplanet_archive, nearby_stars, simbad, solar_system)

log = logging.getLogger(__name__)

FIXTURE_DIR = REPO_ROOT / "db" / "fixture"
SELECTION = FIXTURE_DIR / "selection.toml"
ARCHIVE = FIXTURE_DIR / "catalogs.tar.xz"
MANIFEST = "manifest.json"
# The fixture's database, never DATABASE_URL, which names the loaded one.
URL_VAR = "FIXTURE_DATABASE_URL"
# A database must be named so to be loaded, since loading empties it first.
NAME_SUFFIX = "_fixture"

CNS5, GCNS, HIPPARCOS = cds_catalogs.CNS5, cds_catalogs.GCNS, cds_catalogs.HIPPARCOS
JMDC, JSDC = cds_catalogs.JMDC, cds_catalogs.JSDC
NEA, CANDIDATES = nasa_exoplanet_archive.JOB, gaia_dr4_candidates.JOB
# The jobs whose input is in the repo, or in the tables loaded before them. They run as they are.
DERIVED_JOBS = (nearby_stars.JOB, literature.JOB, names.JOB, solar_system.JOB)


@dataclass(frozen=True)
class TableFrom:
    """A release table the fixture holds rows of, and the indexes its loader gives it."""
    job: Any
    name: str
    unique: tuple[str, ...] = ()
    indexed: tuple[str, ...] = ()

    @property
    def view(self) -> str:
        return f"{self.job.pg_schema}.{self.name}"


TABLES = (
    *(TableFrom(job, t.name, t.unique, t.indexed)
      for job in (CNS5, GCNS, HIPPARCOS, JMDC, JSDC) for t in job.tables),
    *(TableFrom(NEA, t.name, t.unique, t.indexed) for t in nasa_exoplanet_archive.TABLES),
    *(TableFrom(CANDIDATES, t.name, t.unique, t.indexed)
      for t in gaia_dr4_candidates.ESA_TABLES),
    TableFrom(CANDIDATES, gaia_dr4_candidates.HOSTS, gaia_dr4_candidates.HOSTS_UNIQUE,
              gaia_dr4_candidates.HOSTS_INDEXED),
)
# Columns SIMBAD's loader adds to upstream's, so computed again on loading.
SIMBAD_ADDED = {simbad.FETCHED.name, *(c.name for c in simbad.IDENT_EXTRAS)}
SIMBAD_TABLES = [*(s.name for s in simbad.WINDOWED), "otypedef"]


# --- Extracting ----------------------------------------------------------------------------

def _digest(path: Path) -> str:
    """A text file's sha256, the same however git wrote its line endings."""
    return hashlib.sha256(path.read_text(encoding="utf-8").encode("utf-8")).hexdigest()


class _Selection:
    """The objects chosen, as SIMBAD oids and astronomical_objects ids, and the rows."""

    def __init__(self, conn: psycopg.Connection, spec: dict[str, Any]):
        self.conn = conn
        self.spec = spec
        self.objects: set[str] = set()
        self.oids: set[int] = set()
        self.keys: dict[str, set[str]] = {}

    def _column(self, query: str, *args: Any) -> list[Any]:
        return [row[0] for row in self.conn.execute(query, args or None)]

    def choose(self) -> None:
        named = self._named()
        self.objects |= named
        self.oids |= set(self._column(
            "select distinct oidref from simbad.ident where namespace in ('name', 'name-iau')"))
        self.oids |= self._cones()
        for group in self.spec["members"]:
            (parent,) = self._simbad_oids(self._resolve(group["of"]))[:1]
            self.oids.add(parent)
            self.oids |= set(self._column(
                "select distinct child from simbad.h_link where parent = %s order by 1 limit %s",
                parent, group["limit"]))
        self.oids |= set(self._column("select parent from simbad.h_link where child = any(%s)",
                                      self._simbad_oids(named)))
        self._catalog_rows()
        self._close()

    def _resolve(self, name: str) -> list[str]:
        return [str(i) for i in self._column("select object_id from resolve_identifier(%s)", name)]

    def _named(self) -> set[str]:
        found: set[str] = set()
        unknown = []
        for name in self.spec["objects"]:
            ids = self._resolve(name)
            if not ids:
                unknown.append(name)
            found |= set(ids)
        if unknown:
            raise IngestError(f"{SELECTION.name} names objects the loaded database doesn't "
                              f"have: {', '.join(unknown)}")
        curated = tomllib.loads(literature.SOURCE.read_text(encoding="utf-8"))["star"]
        curated = [s["name"] for s in curated]
        entries = tomllib.loads(names.SOURCE.read_text(encoding="utf-8"))["object"]
        for entry in entries:
            curated.append(entry["name"])
            # What else goes by the names we give it: resolution has to choose between them.
            curated += [n for n in (entry.get("display_name"), *entry.get("aliases", [])) if n]
        for name in curated:
            found |= set(self._resolve(name))
        return found

    def _simbad_oids(self, objects: Iterable[str]) -> list[int]:
        return self._column(
            "select record_key::bigint from object_catalog_records "
            "where catalog_id = 'simbad' and object_id = any(%s::uuid[]) order by 1",
            list(objects))

    def _cones(self) -> set[int]:
        """The SIMBAD positions within each cone, all found in one scan of the table."""
        cones = self.spec["cones"]
        rows = self.conn.execute(
            """
            select c.name, b.oid
            from simbad.basic b
            join unnest(%s::text[], %s::float8[], %s::float8[], %s::float8[]) c(name, ra, dec, radius)
              on b.dec between c.dec - c.radius and c.dec + c.radius
             and 2 * asind(least(1, sqrt(power(sind((b.dec - c.dec) / 2), 2)
                 + cosd(b.dec) * cosd(c.dec) * power(sind((b.ra - c.ra) / 2), 2)))) <= c.radius
            """, [[cone[k] for cone in cones] for k in ("name", "ra", "dec", "radius")]).fetchall()
        for name, count in sorted(Counter(name for name, _ in rows).items()):
            log.info("%s: %d positions", name, count)
        return {oid for _, oid in rows}

    def _catalog_rows(self) -> None:
        """The rows chosen by condition, as the objects they stand for or their own keys."""
        rows = dict(self.spec["rows"])
        chosen = {view: self._column(f"select {key} from {view} where {rows.pop(view)}")
                  for view, key in (("cns5.stars", '"CNS5"::text'),
                                    ("gcns.selected", '"GaiaEDR3"::text'),
                                    ("hipparcos.stars", '"HIP"::text'),
                                    ("nea.pscomppars", "'host:' || hostname"),
                                    ("gaia_dr4_candidates.hosts", "candidate_source_id"))}
        if rows:
            raise IngestError(f"{SELECTION.name} chooses rows of tables it can't: "
                              f"{', '.join(rows)}")
        self.hosts = chosen["gaia_dr4_candidates.hosts"]
        for catalog, view in ((CNS5, "cns5.stars"), (GCNS, "gcns.selected"),
                              (HIPPARCOS, "hipparcos.stars"), (NEA, "nea.pscomppars")):
            keys = set(chosen[view])
            self.keys[catalog.catalog.id] = keys
            self.objects |= {str(i) for i in self._column(
                "select object_id from object_catalog_records "
                "where catalog_id = %s and record_key = any(%s)", catalog.catalog.id, list(keys))}
        # A GCNS row reaches its object through SIMBAD's Gaia identifier, not a record.
        self.objects |= {str(i) for i in self._column(
            """
            select so.object_id from nearby.star_objects so
            join nearby.stars n using (catalog_release_id, source_catalog_id, source_row)
            where so.source_catalog_id = 'gcns' and n.gaia_dr3_source_id = any(%s::bigint[])
            """, list(self.keys["gcns"]))}

    def _close(self) -> None:
        """Adds what the chosen objects need to be whole: hosts, planets and every record."""
        while True:
            before = len(self.objects), len(self.oids)
            self.objects |= {str(i) for i in self._column(
                "select object_id from object_catalog_records where catalog_id = 'simbad' "
                "and record_key = any(%s)", [str(o) for o in self.oids])}
            related = self._column(
                """
                select related_object_id from object_relations where object_id = any(%s::uuid[])
                union
                select object_id from object_relations where related_object_id = any(%s::uuid[])
                """, list(self.objects), list(self.objects))
            self.objects |= {str(i) for i in related}
            self.oids |= set(self._simbad_oids(self.objects))
            if (len(self.objects), len(self.oids)) == before:
                break
        for catalog_id, key in self.conn.execute(
                "select catalog_id, record_key from object_catalog_records "
                "where object_id = any(%s::uuid[])", (list(self.objects),)):
            self.keys.setdefault(catalog_id, set()).add(key)
        self.keys["gcns"] |= {str(i) for i in self._column(
            """
            select n.gaia_dr3_source_id from nearby.star_objects so
            join nearby.stars n using (catalog_release_id, source_catalog_id, source_row)
            where so.source_catalog_id = 'gcns' and so.object_id = any(%s::uuid[])
            """, list(self.objects))}
        log.info("%d objects, %d of SIMBAD's", len(self.objects), len(self.oids))

    def queries(self) -> dict[str, tuple[str, list[Any]]]:
        """Each table's rows, as a condition on its view (alias t) and the parameters."""
        oids = [sorted(self.oids)]
        hosts = [sorted({k.removeprefix("host:") for k in self.keys[NEA.catalog.id]
                         if k.startswith("host:")})]
        sources = [sorted(self.hosts)]
        numbers = {c: [sorted(int(k) for k in self.keys[c])] for c in ("cns5", "gcns", "hipparcos")}
        of_hosts = ("t.source_id in (select unnest(array[h.source_id, h.candidate_source_id]) "
                    "from gaia_dr4_candidates.hosts h "
                    "where h.candidate_source_id = any(%s::bigint[]))")
        return {
            "simbad.basic": ("t.oid = any(%s::bigint[])", oids),
            "simbad.ident": ("t.oidref = any(%s::bigint[])", oids),
            "simbad.otypes": ("t.oidref = any(%s::bigint[])", oids),
            "simbad.flux": ("t.oidref = any(%s::bigint[])", oids),
            # Both ends, or a list of members would name an object the fixture hasn't.
            "simbad.h_link": ("t.child = any(%s::bigint[]) and t.parent = any(%s::bigint[])",
                              oids * 2),
            "simbad.otypedef": ("true", []),
            "cns5.stars": ('t."CNS5" = any(%s::int[])', numbers["cns5"]),
            "gcns.selected": ('t."GaiaEDR3" = any(%s::bigint[])', numbers["gcns"]),
            "hipparcos.stars": ('t."HIP" = any(%s::int[])', numbers["hipparcos"]),
            "jmdc.diameters": ('t."ID1" = any(%s)', [sorted(self.keys.get("jmdc", []))]),
            "jsdc.stars": ('t."Name" = any(%s)', [sorted(self.keys.get("jsdc", []))]),
            **{f"nea.{t.name}": ("t.hostname = any(%s)", hosts)
               for t in nasa_exoplanet_archive.TABLES},
            **{t.view: (of_hosts, sources) for t in TABLES if t.job is CANDIDATES},
            "gaia_dr4_candidates.hosts": ("t.candidate_source_id = any(%s::bigint[])", sources),
        }


def _columns_of(conn: psycopg.Connection, release_id: int) -> dict[str, list[dict[str, Any]]]:
    tables: dict[str, list[dict[str, Any]]] = {}
    with conn.cursor(row_factory=dict_row) as cur:
        for row in cur.execute(
                """
                select table_name, column_name as name, ordinal, upstream_datatype, pg_type, unit,
                       ucd, description, documented, details
                from catalog_columns where catalog_release_id = %s order by table_name, ordinal
                """, (release_id,)):
            tables.setdefault(row.pop("table_name"), []).append(row)
    return tables


def _csv(conn: psycopg.Connection, view: str, columns: list[str], condition: str,
         params: list[Any], order: str) -> bytes:
    query = sql.SQL("copy (select {} from {} t where " + condition + " order by " + order
                    + ") to stdout with (format csv, header, encoding 'UTF8')").format(
        sql.SQL(", ").join(sql.Identifier("t", c) for c in columns),
        sql.Identifier(*view.split(".")))
    with conn.cursor() as cur, cur.copy(query, params or None) as pipe:
        return b"".join(bytes(chunk) for chunk in pipe)


def _write(files: dict[str, bytes], path: Path) -> None:
    """A .tar.xz with the same bytes for the same files: no times, owners or order of its own."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + ".part")
    with lzma.open(part, "wb", preset=9 | lzma.PRESET_EXTREME) as xz, \
            tarfile.open(fileobj=xz, mode="w|", format=tarfile.USTAR_FORMAT) as tar:
        for name in sorted(files):
            info = tarfile.TarInfo(name)
            info.size = len(files[name])
            info.mode = 0o644
            tar.addfile(info, io.BytesIO(files[name]))
    part.replace(path)


def extract(cfg: Config) -> dict[str, int]:
    """Writes the fixture's file from the loaded database, which it only reads."""
    spec = tomllib.loads(SELECTION.read_text(encoding="utf-8"))
    files: dict[str, bytes] = {}
    counts: dict[str, int] = {}
    with connect(cfg.database_url, work_mem=cfg.work_mem) as conn:
        conn.execute("set default_transaction_read_only = on")
        # Text as the CSV holds it doesn't depend on the session: dates, floats.
        conn.execute("set datestyle = 'ISO, YMD'; set extra_float_digits = 1; set timezone = 'UTC'")
        with conn.transaction():
            conn.execute("set transaction isolation level repeatable read")
            selection = _Selection(conn, spec)
            selection.choose()
            queries = selection.queries()
            manifest: dict[str, Any] = {"selection_sha256": _digest(SELECTION), "releases": {}}
            held = [simbad.JOB, *dict.fromkeys(t.job for t in TABLES)]
            for catalog in [*(j.catalog for j in held),
                            *(r.catalog for r in gaia_release.RELEASES.values())]:
                active = releases.active_release(conn, catalog.id)
                if not active:
                    raise IngestError(f"The loaded database has no active {catalog.id} release.")
                columns = _columns_of(conn, active["id"])
                manifest["releases"][catalog.id] = {
                    "release_identifier": active["release_identifier"],
                    "source_url": active["source_url"],
                    "retrieved_at": (active["retrieved_at"].isoformat()
                                     if active["retrieved_at"] else None),
                    "content_sha256": active["content_sha256"],
                    "schema_version": active["schema_version"],
                    # The Gaia builds hold no rows here: their counts are of the tiles on R2.
                    "row_counts": active["row_counts"],
                    "columns": columns,
                }
            names_in = {(simbad.SCHEMA, n): simbad.CATALOG_ID for n in SIMBAD_TABLES}
            names_in |= {(t.job.pg_schema, t.name): t.job.catalog.id for t in TABLES}
            for (schema, table), catalog_id in names_in.items():
                view = f"{schema}.{table}"
                if view == "simbad.flux" and conn.execute(
                        "select to_regclass('simbad.flux')").fetchone() == (None,):
                    log.warning("the loaded database has no simbad.flux (harvested before it was "
                                "added), so the fixture has none")
                    continue
                columns = [c["name"] for c in manifest["releases"][catalog_id]["columns"][table]
                           if schema != simbad.SCHEMA or c["name"] not in SIMBAD_ADDED]
                # SIMBAD's tables have no source_row: their rows in the order of all they hold.
                order = ('t::text collate "C"' if schema == simbad.SCHEMA else "t.source_row")
                body = _csv(conn, view, columns, *queries[view], order)
                files[f"{view}.csv"] = body
                counts[view] = sum(1 for _ in csv.reader(io.StringIO(body.decode("utf-8")))) - 1
                log.info("%s: %s rows, %.1f MB", view, f"{counts[view]:,}", len(body) / 1e6)
    files[MANIFEST] = json.dumps(manifest, indent=1, sort_keys=True).encode("utf-8")
    _write(files, ARCHIVE)
    log.info("wrote %s, %.1f MB", ARCHIVE, ARCHIVE.stat().st_size / 1e6)
    return counts


# --- Loading -------------------------------------------------------------------------------

def fixture_url() -> str:
    """The fixture's database, from FIXTURE_DATABASE_URL alone and named as one."""
    url = os.environ.get(URL_VAR, "").strip()
    if not url:
        raise IngestError(f"{URL_VAR} is not set: the database to load the fixture into, never "
                          "the one DATABASE_URL names.")
    name = urlsplit(url).path.strip("/")
    if not name.endswith(NAME_SUFFIX):
        raise IngestError(f"{URL_VAR} names the database {name!r}. Loading empties it first, so "
                          f"its name must end in {NAME_SUFFIX}.")
    return url


def _reset(conn: psycopg.Connection) -> None:
    """Empties a database an earlier load filled, and refuses any other that isn't empty."""
    schemas = [n for (n,) in conn.execute(
        "select nspname from pg_namespace where nspname !~ '^pg_' "
        "and nspname not in ('information_schema', 'public')")]
    (tables,) = conn.execute(
        "select count(*) from pg_class where relnamespace = 'public'::regnamespace "
        "and relkind in ('r', 'v', 'p')").fetchone()
    if (schemas or tables) and "fixture" not in schemas:
        raise IngestError("That database isn't empty, and no fixture load made it. Create an "
                          "empty one for the fixture.")
    with conn.transaction():
        for schema in [*schemas, "public"]:
            conn.execute(sql.SQL("drop schema {} cascade").format(sql.Identifier(schema)))
        conn.execute("create schema public")
        conn.execute("create schema fixture")
        # What the API's tests look for before they take a database to be the fixture
        # (api/test/global-setup.ts).
        conn.execute("create table fixture.loads (archive_sha256 text not null, "
                     "finished_at timestamptz)")


def _release(conn: psycopg.Connection, catalog: CatalogInfo, release: dict[str, Any]) -> int:
    releases.upsert_catalog(conn, catalog)
    return releases.create_release(
        conn, catalog_id=catalog.id, release_identifier=release["release_identifier"],
        source_url=release["source_url"],
        retrieved_at=(datetime.fromisoformat(release["retrieved_at"])
                      if release["retrieved_at"] else None),
        content_sha256=release["content_sha256"], schema_version=release["schema_version"],
        ingest_version=ingest_version(), metadata={"fixture": True})


def _publish(conn: psycopg.Connection, job: Any, release_id: int,
             tables: list[LoadedTable]) -> None:
    for t in tables:
        releases.record_columns(conn, release_id, t.name, t.columns)
    counts = {t.name: t.row_count for t in tables}
    releases.set_row_counts(conn, release_id, counts)
    run_id = releases.start_run(conn, job.catalog.id, ingest_version(), {"fixture": True})
    pipeline.publish(conn, job, run_id, release_id, tables)
    releases.finish_run(conn, run_id, "succeeded", release_id=release_id)
    log.info("%s: %s", job.catalog.id, ", ".join(f"{k}={v:,}" for k, v in counts.items()))


def _load_simbad(conn: psycopg.Connection, release: dict[str, Any], files: Path) -> None:
    job = simbad.JOB
    release_id = _release(conn, job.catalog, release)
    suffix = table_suffix(release["release_identifier"])
    conn.execute("create schema if not exists simbad")
    upstream = {name: [Column(**c) for c in columns
                       if c["name"] not in SIMBAD_ADDED]
                for name, columns in release["columns"].items()}
    paths = {name: files / f"simbad.{name}.csv" for name in SIMBAD_TABLES}
    loaded = simbad.load_whole(conn, upstream, {n: p for n, p in paths.items() if p.is_file()},
                               suffix, release_id)
    _publish(conn, job, release_id, loaded)


def _load_catalog(conn: psycopg.Connection, job: Any, release: dict[str, Any],
                  files: Path) -> None:
    release_id = _release(conn, job.catalog, release)
    suffix = table_suffix(release["release_identifier"])
    conn.execute(sql.SQL("create schema if not exists {}").format(sql.Identifier(job.pg_schema)))
    loaded = []
    for t in (t for t in TABLES if t.job is job):
        columns = [Column(**c) for c in release["columns"][t.name]]
        physical = f"{t.name}_{suffix}"
        count = load_csv(conn, job.pg_schema, physical, columns, files / f"{t.view}.csv",
                         unique=t.unique, indexed=t.indexed)
        loaded.append(LoadedTable(t.name, physical, columns, count))
    _publish(conn, job, release_id, loaded)


def _register_gaia(conn: psycopg.Connection, catalog: CatalogInfo,
                   release: dict[str, Any]) -> None:
    """Describes a Gaia subset, whose rows are tiles on R2, as gaia_release.register does."""
    release_id = _release(conn, catalog, release)
    for table, columns in release["columns"].items():
        releases.record_columns(conn, release_id, table, [Column(**c) for c in columns])
    releases.set_row_counts(conn, release_id, release["row_counts"])
    conn.execute("update catalog_releases set status = 'active', activated_at = now() "
                 "where id = %s", (release_id,))


def load() -> dict[str, Any]:
    """Empties the fixture's database and fills it from the fixture's file."""
    url = fixture_url()
    with tempfile.TemporaryDirectory(prefix="arcosmos-fixture-") as directory:
        files = Path(directory)
        with tarfile.open(ARCHIVE, "r:xz") as tar:
            tar.extractall(files, filter="data")
        manifest = json.loads((files / MANIFEST).read_text(encoding="utf-8"))
        if manifest["selection_sha256"] != _digest(SELECTION):
            raise IngestError(f"{SELECTION.name} changed since {ARCHIVE.name} was extracted. Run "
                              "`pnpm ingest fixture-extract` where the full database is loaded, "
                              "and commit both.")
        held = manifest["releases"]
        # Not load_config(), which reads ingest/.env: no R2, and no other database. The jobs keep
        # their raw files in the directory.
        cfg = Config(database_url=url, data_dir=files / "data",
                     migrations_dir=REPO_ROOT / "db" / "migrations", r2=None)
        archive_sha256 = hashlib.sha256(ARCHIVE.read_bytes()).hexdigest()
        with connect(url) as conn:
            _reset(conn)
            conn.execute("insert into fixture.loads values (%s, null)", (archive_sha256,))
            migrate(conn, cfg.migrations_dir)
            _load_simbad(conn, held[simbad.CATALOG_ID], files)
            for job in dict.fromkeys(t.job for t in TABLES):
                _load_catalog(conn, job, held[job.catalog.id], files)
            for spec in gaia_release.RELEASES.values():
                _register_gaia(conn, spec.catalog, held[spec.catalog.id])
        for job in DERIVED_JOBS:
            pipeline.run(cfg, job)
        stats = identity.sync(cfg)
        with connect(url) as conn:
            conn.execute("vacuum analyze")
            # The API caches nothing for five minutes after data changes, and its cache tests
            # skip while it doesn't (SETTLE_MS, api/src/v1/cache.ts). Nothing answered from
            # this database before, so there is nothing to wait for: it was loaded an hour ago.
            conn.execute("update ingestion_runs set started_at = started_at - interval '1 hour', "
                         "finished_at = finished_at - interval '1 hour'")
            conn.execute("update schema_migrations set applied_at = applied_at - interval '1 hour'")
            conn.execute("update fixture.loads set finished_at = now()")
    return stats
