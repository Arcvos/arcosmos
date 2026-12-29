"""SIMBAD, hosted in PostgreSQL: objects, identifiers, object types, hierarchy and magnitudes.

SIMBAD has no bulk download, so its TAP service is harvested: once in full, then only
what changed. SIMBAD is published under the Open Database License (ODbL 1.0): reuse,
commercial included, is allowed with attribution, and a database derived from it that
we make public must be offered under the ODbL as well.

Tables (views in schema simbad over one physical table per release):
  basic     one row per object (oid): main identifier, object type, ICRS position at
            epoch J2000, proper motion, parallax, radial velocity, spectral and
            morphological type, each with SIMBAD's error, precision, quality and
            reference columns exactly as published
  ident     every identifier of every object, plus its lookup key (normalize_identifier)
            and kind (simbad_namespace)
  otypes    every object type SIMBAD assigns an object, and where each came from
  h_link    parent and child objects (a planet's star, a cluster's members)
  flux      magnitudes in U, B, V, R, I, J, H and K (FLUX_FILTERS), one a row, each with
            its error, quality, system (Vega or AB) and reference
  otypedef  SIMBAD's object type vocabulary and hierarchy
  merges    objects that vanished from SIMBAD since the first harvest, with the object
            each was merged into where that can be told
Rows carry fetched_release_id: the release whose retained raw files hold them.

Harvesting. oids are cut into windows of 250,000. Each table is counted per window in
one GROUP BY query, and fetches are planned from those counts so no query returns more
than 1,000,000 rows (SIMBAD's limit is 2,000,000). Queries run one at a time as async
TAP jobs, in oid order across tables so each region's tables are fetched close together,
and every fetch is checked against its windows' counts. Results are cached in the
release's download directory, so an interrupted harvest resumes where it stopped.

Releases. SIMBAD changes continuously, so a release is named for the date of its newest
change (max basic.update_date). That can trail the harvest date when the data comes
from a mirror. The first harvest is full. After that each run is a delta:
  1. objects with update_date on or after the active release's date are fetched, with
     their identifiers, types and links;
  2. each window's count after replacing those objects is compared with SIMBAD's count
     now, and every window that differs is fetched whole. This catches objects deleted
     or merged upstream, and identifier changes that came without a new update_date;
  3. the new tables are the active ones with the changed objects and windows replaced.
A delta that changes nothing is skipped. Running with --full now and then is the
backstop for changes that leave both update_date and the counts alone. A table added to
the harvest since the active release (as flux was) is fetched whole within a delta.
Hosts are tried in order (CDS, then the Harvard and IDIA mirrors), and one host serves
a whole run. A host whose data is older than the active release is refused.
"""

from __future__ import annotations

import csv
import io
import json
import logging
import math
import re
import shutil
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import psycopg
from psycopg import sql
from psycopg.rows import dict_row

from .. import releases
from ..config import Config
from ..downloads import DownloadedFile, http_client, sha256_file, with_retries
from ..pgload import table_suffix
from ..pipeline import LoadedTable, Snapshot, SnapshotFile, content_sha256
from ..releases import CatalogInfo, Column, IngestError
from ..tap import TapError, TapService, error_message
from ..votable import read_fields

log = logging.getLogger(__name__)

CATALOG_ID = "simbad"
SCHEMA = "simbad"
# Bump when the tables' layout changes; the next run is then a full harvest.
SCHEMA_VERSION = 1

HOSTS = {
    "cds": "https://simbad.cds.unistra.fr/simbad/sim-tap",
    "harvard": "https://simbad.cfa.harvard.edu/simbad/sim-tap",
    "idia": "https://simbad.idia.ac.za/simbad/sim-tap",
}
WINDOW = 250_000            # oids per window: the unit of counting, fetching and checking
MAX_FETCH_ROWS = 1_000_000  # planned rows per query
TAP_MAXREC = 2_000_000      # SIMBAD's row limit; a result this long may be cut short
# Superseded releases whose tables are kept for rollback. The tables take about 20-25 GB
# per release, and validation gates every publish, so none are kept: a release in use
# can be rebuilt with --full. Building a release still needs room for two copies.
KEEP_SUPERSEDED = 0
# Share of a table's rows that may disagree with another table after a harvest of live
# data before the release is refused (see validate).
DRIFT_TOLERANCE = 0.0001
SAMPLE_SUFFIX = ".sample"
WATERMARK = re.compile(r"\d{4}-\d{2}-\d{2}")
HARVEST_FILE = "harvest.json"   # an attempt's settings, in its download directory

CITATION = ("This research has made use of the SIMBAD database, operated at CDS, "
            "Strasbourg, France (Wenger et al. 2000, A&AS 143, 9).")
CATALOG = CatalogInfo(
    id=CATALOG_ID,
    name="SIMBAD",
    provider="CDS, Strasbourg",
    hosting_tier="hosted",
    description=("Identifiers, object types, basic astrometry and hierarchy for "
                 "astronomical objects outside the solar system."),
    homepage_url="https://simbad.cds.unistra.fr/simbad/",
    license="ODbL 1.0 (Open Database License)",
    citation=CITATION,
)


@dataclass(frozen=True)
class TableSpec:
    name: str
    key: str                      # oid column that windows are cut on
    # Second oid column: a row also changes when this object changes (h_link's parent).
    parent_key: str | None = None
    unique: tuple[str, ...] = ()
    indexes: tuple[str, ...] = ()
    # ADQL conditions on the table's rows (alias t): the rows harvested, counted and checked.
    where: tuple[str, ...] = ()


# The magnitudes harvested from SIMBAD's flux table: the optical and near-infrared bands
# named objects are described by. Left out (decided 2026-12-04): Gaia G (Gaia DR3 is hosted
# in full), SDSS ugriz (27 million values, mostly of faint galaxies) and JWST's bands. These
# 8 hold about 43 of its 96 million rows.
FLUX_FILTERS = ("U", "B", "V", "R", "I", "J", "H", "K")

WINDOWED = (
    # hpx is SIMBAD's NESTED HEALPix pixel at order 10; the API's cone search reads it.
    TableSpec("basic", "oid", unique=("oid",), indexes=("hpx",)),
    TableSpec("ident", "oidref", indexes=("normalized", "oidref")),
    TableSpec("otypes", "oidref", indexes=("oidref",)),
    TableSpec("h_link", "child", parent_key="parent", indexes=("child", "parent")),
    # One magnitude a row: an object's value in one filter, with its error, quality, system
    # (Vega or AB) and reference. The API lists them as magnitude_<band>.
    TableSpec("flux", "oidref", indexes=("oidref",),
              where=("t.filter IN (" + ", ".join(f"'{f}'" for f in FLUX_FILTERS) + ")",)),
)
SPECS = {s.name: s for s in WINDOWED}
UPSTREAM_TABLES = [s.name for s in WINDOWED] + ["otypedef"]

FETCHED = Column("fetched_release_id", 0, None, "bigint", None, None,
                 "catalog_releases.id of the release whose retained raw files hold this row",
                 True)
IDENT_EXTRAS = [
    Column("normalized", 0, None, "text", None, None,
           "normalize_identifier(id): the key names are looked up by", True),
    Column("namespace", 0, None, "text", None, None,
           "simbad_namespace(id): the kind of identifier (name, hd, gaia_dr3, ...)", True),
]
MERGES_COLUMNS = [
    Column("old_oid", 1, None, "bigint", None, None, "oid that is no longer in SIMBAD", True),
    Column("new_oid", 2, None, "bigint", None, None,
           "oid it was merged into; null when it was deleted or the successor is unclear",
           True),
    Column("old_main_id", 3, None, "text", None, None, "Its main identifier when last seen",
           True),
    Column("method", 4, None, "text", None, None,
           "main_id (the successor lists the old main identifier), shared_identifiers "
           "(the successor holds most of its identifiers) or deleted", True),
    Column("detected_in", 5, None, "text", None, None,
           "Release whose harvest first missed the oid", True),
]


@dataclass(frozen=True)
class Window:
    index: int
    lo: int
    hi: int


@dataclass(frozen=True)
class FetchJob:
    """Windows fetched together: several small ones in one range, or one large one split."""
    windows: tuple[int, ...]
    ranges: tuple[tuple[int, int], ...]


def grid_windows(max_oid: int) -> list[Window]:
    return [Window(k, k * WINDOW, (k + 1) * WINDOW - 1) for k in range(max_oid // WINDOW + 1)]


def sample_windows(ranges: list[tuple[int, int]]) -> list[Window]:
    """Windows for a development sample: the ranges, cut at window boundaries.

    Counts are grouped by window, so two ranges can't share one.
    """
    pieces: dict[int, Window] = {}
    for lo, hi in sorted(ranges):
        if lo < 0 or lo > hi:
            raise IngestError(f"Sample range {lo}-{hi} isn't a range of oids.")
        k = lo // WINDOW
        while lo <= hi:
            end = min(hi, (k + 1) * WINDOW - 1)
            if k in pieces:
                raise IngestError(f"Sample ranges must fall in different {WINDOW:,}-oid "
                                  f"windows; two fall in {k * WINDOW}-{(k + 1) * WINDOW - 1}.")
            pieces[k] = Window(k, lo, end)
            lo, k = end + 1, k + 1
    return [pieces[k] for k in sorted(pieces)]


def plan_fetches(windows: list[Window], counts: dict[int, int],
                 max_rows: int = MAX_FETCH_ROWS) -> list[FetchJob]:
    """Pack adjacent windows into fetches of at most max_rows; split larger windows evenly."""
    jobs: list[FetchJob] = []
    group: list[Window] = []
    total = 0

    def flush() -> None:
        nonlocal group, total
        if group:
            jobs.append(FetchJob(tuple(w.index for w in group), ((group[0].lo, group[-1].hi),)))
        group, total = [], 0

    for w in windows:
        n = counts.get(w.index, 0)
        if n > max_rows:
            flush()
            parts = math.ceil(n / max_rows)
            width = math.ceil((w.hi - w.lo + 1) / parts)
            ranges = tuple((lo, min(w.hi, lo + width - 1))
                           for lo in range(w.lo, w.hi + 1, width))
            jobs.append(FetchJob((w.index,), ranges))
            continue
        if group and (w.lo != group[-1].hi + 1 or total + n > max_rows):
            flush()
        if n == 0 and not group:
            continue
        group.append(w)
        total += n
    flush()
    # Trailing empty windows add nothing to a fetch; trim them from its range.
    return [_trim(job, windows, counts) for job in jobs]


def _trim(job: FetchJob, windows: list[Window], counts: dict[int, int]) -> FetchJob:
    if len(job.ranges) != 1 or len(job.windows) == 1:
        return job
    by_index = {w.index: w for w in windows}
    kept = list(job.windows)
    while len(kept) > 1 and counts.get(kept[-1], 0) == 0:
        kept.pop()
    return FetchJob(tuple(kept), ((by_index[kept[0]].lo, by_index[kept[-1]].hi),))


def count_csv_rows(path: Path) -> int:
    with open(path, newline="", encoding="utf-8") as f:
        return max(sum(1 for _ in csv.reader(f)) - 1, 0)


def read_counts(path: Path) -> dict[int, int]:
    """A 'w,n' window count result: window index -> rows."""
    with open(path, newline="", encoding="utf-8") as f:
        return {int(float(r["w"])): int(r["n"]) for r in csv.DictReader(f)}


# --- Querying, with results cached for resumption --------------------------------------

@dataclass(frozen=True)
class Fetched:
    name: str
    path: Path
    file: DownloadedFile
    rows: int | None


class Harvest:
    """Query results cached in one release's download directory.

    A result is reused when the same query produced it and its checksum still holds, so
    a rerun after a failure resumes where the harvest stopped.
    """

    def __init__(self, workdir: Path, tap: TapService, windows: list[Window]):
        self.workdir = workdir
        self.tap = tap
        self.windows = windows
        self.by_index = {w.index: w for w in windows}
        self.files: dict[str, Fetched] = {}

    def query(self, name: str, adql: str, *, fmt: str = "csv", cached: bool = True) -> Fetched:
        path = self.workdir / name
        meta_path = self.workdir / f"{name}.json"
        if cached and path.exists() and meta_path.exists():
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            if meta["query"] == adql and sha256_file(path) == meta["file"]["sha256"]:
                fetched = Fetched(name, path, DownloadedFile(**meta["file"]), meta["rows"])
                self.files[name] = fetched
                return fetched
        log.info("querying %s", name)
        downloaded = self.tap.run(adql, path, fmt=fmt,
                                  maxrec=TAP_MAXREC if fmt == "csv" else None)
        rows = count_csv_rows(path) if fmt == "csv" else None
        meta_path.write_text(json.dumps({"query": adql, "rows": rows,
                                         "file": downloaded.to_json()}), encoding="utf-8")
        fetched = Fetched(name, path, downloaded, rows)
        self.files[name] = fetched
        return fetched

    def forget(self, name: str) -> None:
        self.files.pop(name, None)
        for path in (self.workdir / name, self.workdir / f"{name}.json"):
            path.unlink(missing_ok=True)

    def _range_filter(self, column: str, windows: list[Window]) -> str:
        if len(windows) == len(self.windows) and windows == self.windows \
                and all(w.hi - w.lo + 1 == WINDOW for w in windows):
            return f"{column} <= {windows[-1].hi}"
        return "(" + " OR ".join(f"{column} BETWEEN {w.lo} AND {w.hi}" for w in windows) + ")"

    def counts(self, name: str, source: Source, windows: list[Window] | None = None,
               *, cached: bool = True) -> dict[int, int]:
        windows = windows or self.windows
        conditions = [self._range_filter(f"t.{source.key}", windows), *source.where]
        adql = (f"SELECT FLOOR(t.{source.key} / {WINDOW}) AS w, COUNT(*) AS n "
                f"FROM {source.from_clause} WHERE {' AND '.join(conditions)} GROUP BY w")
        counts = read_counts(self.query(name, adql, cached=cached).path)
        if stray := set(counts) - {w.index for w in windows}:
            raise IngestError(f"{name}: SIMBAD counted rows outside the requested windows "
                              f"({sorted(stray)[:5]})")
        return counts

    def fetch(self, prefix: str, plans: list[tuple[Source, dict[int, int]]],
              windows: list[Window] | None = None) -> dict[str, list[str]]:
        """Fetch every planned job of each source, in oid order across sources.

        Going through the oids once, rather than table by table, keeps a region's tables
        minutes apart instead of hours, so they agree even while SIMBAD changes. Each job is
        checked against its windows' counts. If they disagree, its windows are counted
        again (SIMBAD may have changed meanwhile) and the job fetched once more; the counts
        are updated in place. Returns the files fetched per source label.
        """
        jobs = [(job.ranges[0][0], order, source, counts, job)
                for order, (source, counts) in enumerate(plans)
                for job in plan_fetches(windows or self.windows, counts)]
        names: dict[str, list[str]] = {source.label: [] for source, _ in plans}
        for _, _, source, counts, job in sorted(jobs, key=lambda j: j[:2]):
            names[source.label] += self._fetch_checked(prefix, source, counts, job)
        return names

    def _fetch_checked(self, prefix: str, source: Source, counts: dict[int, int],
                       job: FetchJob) -> list[str]:
        expected = sum(counts.get(i, 0) for i in job.windows)
        fetched = self._fetch_job(prefix, source, job)
        got = sum(f.rows or 0 for f in fetched)
        if got != expected:
            job_windows = [self.by_index[i] for i in job.windows]
            label = (f"recount.{prefix}{source.label}."
                     f"{job_windows[0].lo}-{job_windows[-1].hi}.csv")
            recount = self.counts(label, source, job_windows, cached=False)
            now = sum(recount.values())
            log.warning("%s%s %s: fetched %d rows but counted %d; SIMBAD now counts %d",
                        prefix, source.label, job.ranges, got, expected, now)
            for i in job.windows:
                counts[i] = recount.get(i, 0)
            if got != now:
                for f in fetched:
                    self.forget(f.name)
                fetched = self._fetch_job(prefix, source, job)
                got = sum(f.rows or 0 for f in fetched)
                if got != now:
                    raise IngestError(
                        f"{prefix}{source.label} {job.ranges}: fetched {got} rows, SIMBAD "
                        f"counts {now}. SIMBAD may be changing under the harvest; rerun "
                        "later to resume.")
        return [f.name for f in fetched]

    def _fetch_job(self, prefix: str, source: Source, job: FetchJob) -> list[Fetched]:
        fetched = []
        for lo, hi in job.ranges:
            fetched += self._fetch_range(prefix, source, lo, hi)
        return fetched

    def _fetch_range(self, prefix: str, source: Source, lo: int, hi: int) -> list[Fetched]:
        conditions = [f"t.{source.key} BETWEEN {lo} AND {hi}", *source.where]
        adql = f"SELECT t.* FROM {source.from_clause} WHERE {' AND '.join(conditions)}"
        name = f"{prefix}{source.label}.{lo}-{hi}.csv"
        result = self.query(name, adql)
        if (result.rows or 0) < TAP_MAXREC:
            return [result]
        # Cut short at SIMBAD's limit: split the range and fetch both halves.
        if lo == hi:
            raise IngestError(f"{name}: one oid has {TAP_MAXREC:,} rows or more")
        log.info("%s reached SIMBAD's row limit; splitting it", name)
        self.forget(name)
        mid = (lo + hi) // 2
        return self._fetch_range(prefix, source, lo, mid) + \
            self._fetch_range(prefix, source, mid + 1, hi)


@dataclass(frozen=True)
class Source:
    """Rows of a table to count and fetch: all of them, or those of changed objects."""
    label: str
    table: str
    key: str
    from_clause: str
    where: tuple[str, ...] = ()


def all_rows(spec: TableSpec) -> Source:
    return Source(spec.name, spec.name, spec.key, f"{spec.name} AS t", spec.where)


def changed_rows(spec: TableSpec, since: str) -> list[Source]:
    """Rows to refetch for objects changed since `since`.

    A link changes with either end. Rows whose child changed and rows whose parent
    changed while the child didn't are fetched separately, so none is fetched twice.
    """
    if spec.name == "basic":
        return [Source("basic", "basic", "oid", "basic AS t", (f"t.update_date >= '{since}'",))]
    sources = [Source(spec.name, spec.name, spec.key,
                      f"{spec.name} AS t JOIN basic AS b ON b.oid = t.{spec.key}",
                      (f"b.update_date >= '{since}'", *spec.where))]
    if spec.parent_key:
        sources.append(Source(
            f"{spec.name}_by_{spec.parent_key}", spec.name, spec.key,
            f"{spec.name} AS t JOIN basic AS b ON b.oid = t.{spec.parent_key} "
            f"JOIN basic AS c ON c.oid = t.{spec.key}",
            (f"b.update_date >= '{since}'", f"c.update_date < '{since}'", *spec.where)))
    return sources


# --- The job ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Simbad:
    catalog: CatalogInfo = CATALOG
    pg_schema: str = SCHEMA
    schema_version: int = SCHEMA_VERSION
    full: bool = False
    host: str | None = None                       # key of HOSTS, or a TAP URL
    sample: tuple[tuple[int, int], ...] = ()      # development: harvest only these oids

    # Snapshot: harvest -----------------------------------------------------------------

    def snapshot(self, cfg: Config, conn: psycopg.Connection, *, release: str | None,
                 refresh: bool) -> Snapshot:
        active = releases.active_release(conn, CATALOG_ID)
        downloads = cfg.data_dir / "downloads" / CATALOG_ID
        if refresh:
            shutil.rmtree(downloads, ignore_errors=True)
        with http_client() as client:
            tap, probe = self._connect(client, self.host_order(_unfinished_hosts(downloads)))
            base = self._delta_base(conn, active)
            if base and probe["newest"] < base["metadata"]["watermark"]:
                raise IngestError(
                    f"{tap.base_url} has data up to {probe['newest']}, older than the active "
                    f"release ({base['metadata']['watermark']}). Use another --host, or wait.")
            settings = {"mode": "delta" if base else "full", "host": tap.base_url,
                        "window": WINDOW, "sample_ranges": [list(r) for r in self.sample],
                        "base_release": base["release_identifier"] if base else None}
            resumed = _unfinished_attempt(conn, downloads, settings)
            if resumed:
                identifier, settings = resumed
                log.info("resuming the unfinished harvest of release %s", identifier)
            else:
                identifier = release or _release_identifier(conn, probe["newest"],
                                                            bool(self.sample))
                settings |= {"watermark": probe["newest"], "max_oid": probe["max_oid"],
                             "upstream_objects": probe["objects"]}
            workdir = downloads / identifier
            workdir.mkdir(parents=True, exist_ok=True)
            (workdir / HARVEST_FILE).write_text(json.dumps(settings, indent=2),
                                                encoding="utf-8")
            windows = (sample_windows(list(self.sample)) if self.sample
                       else grid_windows(settings["max_oid"]))
            h = Harvest(workdir, tap, windows)
            log.info("SIMBAD %s harvest from %s, data up to %s, %d windows",
                     settings["mode"], tap.base_url, settings["watermark"], len(windows))

            for name in UPSTREAM_TABLES:
                h.query(f"{name}.fields.vot", f"SELECT TOP 0 * FROM {name}", fmt="votable")
            table_list = ", ".join(f"'{t}'" for t in UPSTREAM_TABLES)
            h.query("tap_schema_columns.csv",
                    "SELECT table_name, column_name, datatype, unit, ucd, description "
                    f"FROM TAP_SCHEMA.columns WHERE table_name IN ({table_list})")
            h.query("otypedef.csv", "SELECT * FROM otypedef")
            totals = {s.name: h.counts(f"counts.{s.name}.csv", all_rows(s)) for s in WINDOWED}

            suffix = table_suffix(identifier)
            data_files: dict[str, dict[str, list[str]]] = {}
            details: dict[str, Any] = {}
            if base:
                self._check_columns(conn, base, workdir)
                changed = self._harvest_delta(conn, h, base, totals, suffix, data_files, details)
            else:
                data_files["full"] = h.fetch("", [(all_rows(s), totals[s.name])
                                                  for s in WINDOWED])
                changed = True

        files = [SnapshotFile(f.name, f.path, f.file.source_url, f.file.sha256, f.file.bytes,
                              datetime.fromisoformat(f.file.retrieved_at))
                 for f in sorted(h.files.values(), key=lambda f: f.name)]
        metadata = {
            **settings,
            "upstream_window_counts": {t: {str(w): n for w, n in sorted(c.items())}
                                       for t, c in totals.items()},
            "data_files": data_files,
            "normalizer": _normalizer_fingerprint(conn),
            "license": CATALOG.license,
            **details,
        }
        if not changed:
            log.info("SIMBAD hasn't changed since release %s", active["release_identifier"])
            _drop_staging(conn, suffix)
            shutil.rmtree(workdir, ignore_errors=True)
            return Snapshot(identifier, active["content_sha256"], files=[], metadata=metadata)
        return Snapshot(
            release_identifier=identifier,
            content_sha256=content_sha256(files),
            source_url=tap.base_url,
            retrieved_at=max(f.retrieved_at for f in files),
            files=files,
            metadata=metadata,
        )

    def host_order(self, unfinished: list[str]) -> list[str]:
        """Hosts to try: the one asked for, else hosts with an unfinished harvest first (a
        harvest resumes only on the host it started on), then CDS and its mirrors."""
        if self.host:
            return [HOSTS.get(self.host, self.host)]
        return list(dict.fromkeys([*unfinished, *HOSTS.values()]))

    def _connect(self, client: httpx.Client,
                 candidates: list[str]) -> tuple[TapService, dict[str, Any]]:
        """The first host that answers, and what it holds: newest change, top oid, objects."""
        query =("SELECT MAX(update_date) AS newest, MAX(oid) AS max_oid, COUNT(*) AS objects "
                 "FROM basic")
        failures = []
        for url in candidates:
            def probe(url: str = url) -> dict[str, Any]:
                response = client.get(f"{url}/sync", params={
                    "REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "QUERY": query})
                response.raise_for_status()
                if message := error_message(response.content):
                    raise TapError(message)
                row = next(csv.DictReader(io.StringIO(response.text)))
                return {"newest": row["newest"], "max_oid": int(row["max_oid"]),
                        "objects": int(row["objects"])}
            try:
                result = with_retries(f"probe {url}", 2, probe)
            except (httpx.HTTPError, TapError, ValueError, KeyError, StopIteration) as exc:
                log.warning("%s unavailable: %s", url, exc)
                failures.append(f"{url}: {exc}")
                continue
            if not WATERMARK.fullmatch(result["newest"] or ""):
                raise IngestError(f"{url} reported {result['newest']!r} as its newest change")
            return TapService(url, client), result
        raise IngestError("No SIMBAD TAP service answered: " + "; ".join(failures))

    def _delta_base(self, conn: psycopg.Connection,
                    active: dict[str, Any] | None) -> dict[str, Any] | None:
        """The active release, if this run can be a delta on top of it."""
        if not active or self.full:
            return None
        meta = active["metadata"]
        reason = None
        if active["schema_version"] != SCHEMA_VERSION:
            reason = f"its layout is version {active['schema_version']}"
        elif meta.get("sample_ranges", []) != [list(r) for r in self.sample]:
            reason = "it covers different oid ranges"
        elif not _tables_exist(conn, active):
            reason = "its tables are gone"
        if reason:
            log.info("full harvest: the active release %s can't be a base (%s)",
                     active["release_identifier"], reason)
            return None
        return active

    def _check_columns(self, conn: psycopg.Connection, base: dict[str, Any],
                       workdir: Path) -> None:
        with conn.cursor() as cur:
            known = {(t, c, d) for t, c, d in cur.execute(
                "select table_name, column_name, upstream_datatype from catalog_columns"
                " where catalog_release_id = %s and upstream_datatype is not null",
                (base["id"],))}
        # A table the base release doesn't have yet is fetched whole (_added_tables), so
        # only the base's own tables must keep their columns.
        tables = {t for t, _, _ in known}
        now = {(t, f.name, f.datatype) for t in UPSTREAM_TABLES if t in tables
               for f in read_fields(workdir / f"{t}.fields.vot")}
        if known != now:
            raise IngestError(
                "SIMBAD's columns changed since the active release (new: "
                f"{sorted(now - known)[:5]}, gone: {sorted(known - now)[:5]}). "
                "Run `pnpm ingest simbad --full`.")

    def _harvest_delta(self, conn: psycopg.Connection, h: Harvest, base: dict[str, Any],
                       totals: dict[str, dict[int, int]], suffix: str,
                       data_files: dict[str, dict[str, list[str]]],
                       details: dict[str, Any]) -> bool:
        """Fetch changed objects, then every window whose count no longer adds up, and any
        table the base release doesn't have, whole.

        Returns False when nothing differs from the base release.
        """
        since = base["metadata"]["watermark"]
        workdir = h.workdir
        columns = _upstream_columns(workdir)
        added = _added_tables(base)
        if added:
            log.info("new since release %s, fetched whole: %s", base["release_identifier"],
                     ", ".join(s.name for s in added))
            data_files["added"] = h.fetch("added.", [(all_rows(s), totals[s.name]) for s in added])
            details["added_tables"] = [s.name for s in added]
        kept = [s for s in WINDOWED if s not in added]
        sources = [(spec, source) for spec in kept for source in changed_rows(spec, since)]
        delta = h.fetch("delta.", [(source, h.counts(f"changed.{source.label}.csv", source))
                                   for _, source in sources])
        for spec, source in sources:
            _stage(conn, f"_delta_{source.label}_{suffix}", columns[spec.name],
                   [workdir / n for n in delta[source.label]])
        data_files["delta"] = delta

        base_suffix = table_suffix(base["release_identifier"])
        previous = {t: {int(w): n for w, n in v["window_counts"].items()}
                    for t, v in base["metadata"]["tables"].items() if "window_counts" in v}
        stale: set[int] = set()
        for spec in kept:
            projected = _projected_counts(conn, Delta(spec, suffix, base_suffix, []),
                                          previous[spec.name])
            upstream = totals[spec.name]
            differ = {w for w in set(projected) | set(upstream)
                      if projected.get(w, 0) != upstream.get(w, 0)}
            if differ:
                log.info("%s: %d windows differ from SIMBAD's counts after the delta",
                         spec.name, len(differ))
            stale |= differ
        stale_windows = [w for w in h.windows if w.index in stale]
        refetch = (h.fetch("refetch.", [(all_rows(s), totals[s.name]) for s in kept],
                           stale_windows)
                   if stale_windows else {s.name: [] for s in kept})
        for spec in kept:
            _stage(conn, f"_refetch_{spec.name}_{suffix}", columns[spec.name],
                   [workdir / n for n in refetch[spec.name]])
        data_files["refetch"] = refetch

        (changed_objects,) = conn.execute(sql.SQL("select count(*) from {}").format(
            sql.Identifier(SCHEMA, f"_delta_basic_{suffix}"))).fetchone()
        refetched = [[w.lo, w.hi] for w in stale_windows]
        details.update(changed_objects=changed_objects, refetched_windows=refetched)
        log.info("delta: %d objects changed since %s, %d windows fetched whole",
                 changed_objects, since, len(stale_windows))
        return bool(added) or not all(
            _delta_matches_base(conn, Delta(spec, suffix, base_suffix, refetched), columns[spec.name])
            for spec in kept)

    # Load: build the release tables ----------------------------------------------------

    def load(self, conn: psycopg.Connection, snapshot: Snapshot,
             suffix: str) -> list[LoadedTable]:
        meta = snapshot.metadata
        release = releases.release_by_identifier(conn, CATALOG_ID, snapshot.release_identifier)
        release_id = release["id"]
        workdir = snapshot.files[0].path.parent
        upstream = _upstream_columns(workdir)
        base_suffix = table_suffix(meta["base_release"]) if meta["base_release"] else None

        loaded = []
        for spec in WINDOWED:
            columns = upstream[spec.name]
            if meta["mode"] == "full":
                _build_full(conn, spec, columns, suffix, release_id,
                            [workdir / n for n in meta["data_files"]["full"][spec.name]])
            elif spec.name in meta.get("added_tables", []):
                # New since the base release: there's nothing to build a delta on.
                _build_full(conn, spec, columns, suffix, release_id,
                            [workdir / n for n in meta["data_files"]["added"][spec.name]])
            else:
                recompute = meta["normalizer"] != _base_metadata(conn, meta)["normalizer"]
                _build_delta(conn, spec, columns, suffix, base_suffix, release_id,
                             meta["refetched_windows"], recompute)
            loaded.append(_finish(conn, spec, columns, suffix,
                                  allow_empty=bool(meta["sample_ranges"]) and spec.name != "basic"))
        loaded.append(_load_otypedef(conn, upstream["otypedef"], suffix, workdir / "otypedef.csv"))

        merges, detected = _build_merges(conn, suffix, _previous_suffix(conn, meta),
                                         snapshot.release_identifier)
        loaded.append(LoadedTable("merges", merges, MERGES_COLUMNS, _count(conn, merges),
                                  allow_empty=True, details={"detected": detected}))
        _drop_staging(conn, suffix)
        return loaded

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]:
        problems = []
        upstream = snapshot.metadata["upstream_window_counts"]
        for t in tables:
            if t.name not in upstream:
                continue
            local = t.details["window_counts"]
            differ = [(w, upstream[t.name].get(w, 0), local.get(w, 0))
                      for w in sorted(set(upstream[t.name]) | set(local), key=int)
                      if upstream[t.name].get(w, 0) != local.get(w, 0)]
            if differ:
                examples = ", ".join(f"window {w}: SIMBAD {u:,}, loaded {n:,}"
                                     for w, u, n in differ[:3])
                problems.append(f"{t.name}: {len(differ)} windows don't match SIMBAD's counts "
                                f"({examples})")

        physical = {t.name: sql.Identifier(SCHEMA, t.physical) for t in tables}
        rows = {t.name: t.row_count for t in tables}
        checks = [
            ("identifiers of objects missing from basic", "ident",
             "select count(*) from {ident} i where not exists "
             "(select 1 from {basic} b where b.oid = i.oidref)"),
            ("object types of objects missing from basic", "otypes",
             "select count(*) from {otypes} t where not exists "
             "(select 1 from {basic} b where b.oid = t.oidref)"),
            ("objects without any identifier", "basic",
             "select count(*) from {basic} b where not exists "
             "(select 1 from {ident} i where i.oidref = b.oid)"),
            # SIMBAD pads identifiers inconsistently ('HH 367A' as main_id, 'HH  367A'
            # in ident), so they're compared with whitespace collapsed.
            ("objects whose main identifier isn't among their identifiers", "basic",
             "select count(*) from {basic} b where not exists (select 1 from {ident} i "
             "where i.oidref = b.oid and regexp_replace(i.id, '\\s+', ' ', 'g') "
             "= regexp_replace(b.main_id, '\\s+', ' ', 'g'))"),
            ("magnitudes of objects missing from basic", "flux",
             "select count(*) from {flux} f where not exists "
             "(select 1 from {basic} b where b.oid = f.oidref)"),
        ]
        if not snapshot.metadata["sample_ranges"]:
            # A sample's links can point outside its ranges, and objects created after
            # the harvest began (above max_oid) aren't in it.
            checks.append(("links to objects missing from basic", "h_link",
                           "select count(*) from {h_link} l where not exists (select 1 from "
                           "{basic} b where b.oid = l.child) or (l.parent <= {max_oid} and "
                           "not exists (select 1 from {basic} b where b.oid = l.parent))"))
        # SIMBAD changes during a harvest, so a few rows can disagree across tables: an
        # object merged away between fetching its window's objects and its identifiers.
        # The next delta repairs them (that window's counts will differ). A few are
        # recorded on the release; more than DRIFT_TOLERANCE of a table fails it.
        drift = {}
        for label, table, query in checks:
            (n,) = conn.execute(sql.SQL(query).format(
                **physical, max_oid=sql.Literal(snapshot.metadata["max_oid"]))).fetchone()
            if not n:
                continue
            if n > max(10, rows[table] * DRIFT_TOLERANCE):
                problems.append(f"{n:,} {label}")
            else:
                log.warning("%d %s; left for the next delta to repair", n, label)
                drift[label] = n
        if drift:
            next(t for t in tables if t.name == "basic").details["cross_table_drift"] = drift
        return problems

    def after_publish(self, cfg: Config, conn: psycopg.Connection, release_id: int,
                      snapshot: Snapshot) -> None:
        """Drop the tables of superseded releases (see KEEP_SUPERSEDED) and the downloads."""
        with conn.cursor(row_factory=dict_row) as cur:
            superseded = cur.execute(
                "select id, release_identifier, metadata from catalog_releases"
                " where catalog_id = %s and status = 'superseded'"
                " order by activated_at desc nulls last, id desc", (CATALOG_ID,)).fetchall()
        for old in superseded[KEEP_SUPERSEDED:]:
            if old["metadata"].get("tables_dropped_at"):
                continue
            old_suffix = table_suffix(old["release_identifier"])
            for name in [*SPECS, "otypedef", "merges"]:
                conn.execute(sql.SQL("drop table if exists {}").format(
                    sql.Identifier(SCHEMA, f"{name}_{old_suffix}")))
            releases.add_release_metadata(conn, old["id"], {
                "tables_dropped_at": datetime.now(UTC).isoformat(timespec="seconds")})
            log.info("dropped the tables of superseded release %s", old["release_identifier"])
        # Raw files are retained in R2 (or data/raw); downloads of this and any abandoned
        # attempt aren't needed any more.
        shutil.rmtree(cfg.data_dir / "downloads" / CATALOG_ID, ignore_errors=True)


JOB = Simbad()


# --- Helpers ---------------------------------------------------------------------------

def _added_tables(base: dict[str, Any]) -> list[TableSpec]:
    """Tables harvested now that the base release doesn't have, so a delta fetches them whole.

    Adding a table to WINDOWED needs no full harvest of the others: the next delta brings
    it in, and from then on it's a table like the rest.
    """
    have = set(base["metadata"].get("tables", {}))
    return [s for s in WINDOWED if s.name not in have]


def _release_identifier(conn: psycopg.Connection, watermark: str, sample: bool) -> str:
    """The data date, with .2, .3 ... when a release of that date was already published."""
    base = watermark + (SAMPLE_SUFFIX if sample else "")
    statuses = dict(conn.execute(
        "select release_identifier, status from catalog_releases"
        " where catalog_id = %s and (release_identifier = %s or release_identifier like %s)",
        (CATALOG_ID, base, base + ".%")).fetchall())
    n = 1
    while True:
        candidate = base if n == 1 else f"{base}.{n}"
        if statuses.get(candidate) in (None, "loading", "failed"):
            return candidate
        n += 1


def _unfinished_hosts(downloads: Path) -> list[str]:
    """Hosts of interrupted harvests, latest first."""
    markers = sorted(downloads.glob(f"*/{HARVEST_FILE}"), key=lambda p: p.stat().st_mtime,
                     reverse=True)
    return [json.loads(m.read_text(encoding="utf-8"))["host"] for m in markers]


def _unfinished_attempt(conn: psycopg.Connection, downloads: Path, settings: dict[str, Any],
                        ) -> tuple[str, dict[str, Any]] | None:
    """The latest interrupted harvest made with the same settings, to resume.

    A published release's downloads are deleted, so any left are unfinished. Resuming
    keeps that attempt's data date and oid range even if SIMBAD has moved on since, so
    its cached results stay valid; the next delta picks up what changed meanwhile.
    """
    for marker in sorted(downloads.glob(f"*/{HARVEST_FILE}"), key=lambda p: p.stat().st_mtime,
                         reverse=True):
        previous = json.loads(marker.read_text(encoding="utf-8"))
        if any(previous.get(k) != v for k, v in settings.items()):
            continue
        identifier = marker.parent.name
        existing = releases.release_by_identifier(conn, CATALOG_ID, identifier)
        if existing and existing["status"] in ("active", "superseded"):
            continue
        return identifier, previous
    return None


def _normalizer_fingerprint(conn: psycopg.Connection) -> str:
    """Changes when normalize_identifier does, so stored keys are known to be stale."""
    (digest,) = conn.execute(
        "select md5(pg_get_functiondef('normalize_identifier(text)'::regprocedure))").fetchone()
    return digest


def _tables_exist(conn: psycopg.Connection, release: dict[str, Any]) -> bool:
    """Whether the release's tables are still there. A table added to the harvest since
    (_added_tables) isn't expected of it."""
    suffix = table_suffix(release["release_identifier"])
    added = _added_tables(release)
    names = [f"{SCHEMA}.{s.name}_{suffix}" for s in WINDOWED if s not in added]
    (present,) = conn.execute("select count(to_regclass(n)) from unnest(%s::text[]) n",
                              (names,)).fetchone()
    return present == len(names)


def _base_metadata(conn: psycopg.Connection, meta: dict[str, Any]) -> dict[str, Any]:
    base = releases.release_by_identifier(conn, CATALOG_ID, meta["base_release"])
    if base is None:
        raise IngestError(f"Base release {meta['base_release']} is gone.")
    return base["metadata"]


def _previous_suffix(conn: psycopg.Connection, meta: dict[str, Any]) -> str | None:
    """Tables to compare with for merges: the base, or the release a full harvest replaces."""
    if meta["base_release"]:
        return table_suffix(meta["base_release"])
    active = releases.active_release(conn, CATALOG_ID)
    if (active and active["metadata"].get("sample_ranges", []) == meta["sample_ranges"]
            and _tables_exist(conn, active)):
        return table_suffix(active["release_identifier"])
    return None


def _upstream_columns(workdir: Path) -> dict[str, list[Column]]:
    """Each table's columns as its query returns them, documented from TAP_SCHEMA."""
    documented: dict[tuple[str, str], dict[str, str]] = {}
    with open(workdir / "tap_schema_columns.csv", newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            documented[(row["table_name"], row["column_name"])] = row
    result = {}
    for table in UPSTREAM_TABLES:
        columns = []
        for ordinal, f in enumerate(read_fields(workdir / f"{table}.fields.vot"), start=1):
            pg_type = f.pg_type()
            if pg_type is None:
                raise IngestError(f"{table}.{f.name} has type {f.datatype!r} "
                                  f"(arraysize {f.arraysize!r}), which has no lossless mapping.")
            published = documented.get((table, f.name), {})
            columns.append(Column(
                name=f.name, ordinal=ordinal, upstream_datatype=f.datatype, pg_type=pg_type,
                unit=f.unit or published.get("unit") or None,
                ucd=f.ucd or published.get("ucd") or None,
                description=f.description or published.get("description") or None,
                documented=bool(published),
            ))
        result[table] = columns
    return result


def _numbered(columns: list[Column]) -> list[Column]:
    return [Column(c.name, i, c.upstream_datatype, c.pg_type, c.unit, c.ucd, c.description,
                   c.documented, c.details) for i, c in enumerate(columns, start=1)]


def _definitions(columns: list[Column]) -> sql.Composable:
    return sql.SQL(", ").join(sql.SQL("{} {}").format(sql.Identifier(c.name), sql.SQL(c.pg_type))
                              for c in columns)


def _names(columns: list[Column], alias: str | None = None) -> sql.Composable:
    return sql.SQL(", ").join(
        sql.Identifier(alias, c.name) if alias else sql.Identifier(c.name) for c in columns)


def _create_table(conn: psycopg.Connection, target: sql.Identifier, columns: list[Column],
                  *, unlogged: bool = False) -> None:
    conn.execute(sql.SQL("drop table if exists {}").format(target))
    conn.execute(sql.SQL("create {} table {} ({})").format(
        sql.SQL("unlogged" if unlogged else ""), target, _definitions(columns)))


def _copy_csv(conn: psycopg.Connection, target: sql.Identifier, path: Path,
              columns: list[Column]) -> None:
    with open(path, newline="", encoding="utf-8") as f:
        header = next(csv.reader(f), None)
    expected = [c.name for c in columns]
    if header is None or sorted(header) != sorted(expected):
        raise IngestError(f"{path.name} has columns {header}, expected {expected}")
    copy = sql.SQL("copy {} ({}) from stdin with (format csv, header match, encoding 'UTF8')"
                   ).format(target, sql.SQL(", ").join(map(sql.Identifier, header)))
    with conn.cursor() as cur, cur.copy(copy) as pipe, open(path, "rb") as f:
        while chunk := f.read(1 << 20):
            pipe.write(chunk)


def _stage(conn: psycopg.Connection, name: str, columns: list[Column],
           files: list[Path]) -> None:
    target = sql.Identifier(SCHEMA, name)
    _create_table(conn, target, columns, unlogged=True)
    for path in files:
        _copy_csv(conn, target, path, columns)
    conn.execute(sql.SQL("analyze {}").format(target))


def _drop_staging(conn: psycopg.Connection, suffix: str) -> None:
    labels = [*SPECS, *(f"{s.name}_by_{s.parent_key}" for s in WINDOWED if s.parent_key)]
    for kind in ("_delta", "_refetch", "_full"):
        for label in labels:
            conn.execute(sql.SQL("drop table if exists {}").format(
                sql.Identifier(SCHEMA, f"{kind}_{label}_{suffix}")))


@dataclass(frozen=True)
class Delta:
    """How a delta replaces one table's rows in the base release.

    A base row is replaced when its object changed, when its parent changed (h_link),
    or when its window was fetched whole. Changed objects are those fetched from basic.
    Parents can lie outside the harvested ranges in a sample, so changed parents also
    include those named by the rows fetched because their parent changed.
    """
    spec: TableSpec
    suffix: str
    base_suffix: str
    refetched: list[list[int]]

    def _staged(self, label: str) -> sql.Identifier:
        return sql.Identifier(SCHEMA, f"_delta_{label}_{self.suffix}")

    @property
    def base(self) -> sql.Identifier:
        return sql.Identifier(SCHEMA, f"{self.spec.name}_{self.base_suffix}")

    @property
    def by_parent(self) -> str | None:
        return f"{self.spec.name}_by_{self.spec.parent_key}" if self.spec.parent_key else None

    def changed(self) -> sql.Composable:
        """Condition on a base row t: its object or its parent changed."""
        basic = self._staged("basic")
        condition = sql.SQL("exists (select 1 from {} c where c.oid = t.{})").format(
            basic, sql.Identifier(self.spec.key))
        if self.by_parent:
            parent = sql.Identifier(self.spec.parent_key)
            condition = sql.SQL(
                "({} or exists (select 1 from {} c where c.oid = t.{p}) "
                "or exists (select 1 from {} f where f.{p} = t.{p}))").format(
                condition, basic, self._staged(self.by_parent), p=parent)
        return condition

    def in_refetched(self) -> sql.Composable:
        """Condition on a row t: its window was fetched whole."""
        return sql.SQL("exists (select 1 from unnest({}::bigint[], {}::bigint[]) r(lo, hi) "
                       "where t.{} between r.lo and r.hi)").format(
            sql.Literal([lo for lo, _ in self.refetched]),
            sql.Literal([hi for _, hi in self.refetched]), sql.Identifier(self.spec.key))

    def delta_rows(self, columns: list[Column]) -> sql.Composable:
        """Rows fetched for changed objects (both kinds for h_link)."""
        cols = _names(columns, "t")
        rows = sql.SQL("select {} from {} t").format(cols, self._staged(self.spec.name))
        if self.by_parent:
            rows = sql.SQL("{} union all select {} from {} t").format(
                rows, cols, self._staged(self.by_parent))
        return rows

    def new_rows(self, columns: list[Column]) -> sql.Composable:
        """Fetched rows that go into the new table: delta rows outside refetched windows,
        and the refetched windows' rows."""
        refetch = sql.Identifier(SCHEMA, f"_refetch_{self.spec.name}_{self.suffix}")
        return sql.SQL("select {cols} from ({delta}) t where not {refetched} "
                       "union all select {cols} from {refetch} t").format(
            cols=_names(columns, "t"), delta=self.delta_rows(columns),
            refetched=self.in_refetched(), refetch=refetch)

    def replaced(self) -> sql.Composable:
        return sql.SQL("({} or {})").format(self.changed(), self.in_refetched())


def _count(conn: psycopg.Connection, physical: str) -> int:
    (n,) = conn.execute(sql.SQL("select count(*) from {}").format(
        sql.Identifier(SCHEMA, physical))).fetchone()
    return n


def _ident_select(columns: list[Column], source: sql.Composable, release_id: int,
                  ) -> sql.Composable:
    """Identifier rows with their lookup key and namespace computed."""
    return sql.SQL("select {}, normalize_identifier(t.id), simbad_namespace(t.id), "
                   "{}::bigint from {} t").format(_names(columns, "t"), sql.Literal(release_id),
                                                 source)


def _build_full(conn: psycopg.Connection, spec: TableSpec, columns: list[Column], suffix: str,
                release_id: int, files: list[Path]) -> None:
    target = sql.Identifier(SCHEMA, f"{spec.name}_{suffix}")
    log.info("loading %s.%s from %d files", SCHEMA, f"{spec.name}_{suffix}", len(files))
    if spec.name == "ident":
        # Keys are computed in one CREATE TABLE AS, which PostgreSQL can run in parallel.
        staging = f"_full_ident_{suffix}"
        _stage(conn, staging, columns, files)
        conn.execute(sql.SQL("drop table if exists {}").format(target))
        conn.execute(sql.SQL("create table {} ({}, normalized, namespace, fetched_release_id) "
                             "as {}").format(
            target, _names(columns),
            _ident_select(columns, sql.Identifier(SCHEMA, staging), release_id)))
        return
    _create_table(conn, target, columns + [FETCHED])
    conn.execute(sql.SQL("alter table {} alter column fetched_release_id set default {}").format(
        target, sql.Literal(release_id)))
    for path in files:
        _copy_csv(conn, target, path, columns)
    conn.execute(sql.SQL("alter table {} alter column fetched_release_id drop default").format(
        target))


def _build_delta(conn: psycopg.Connection, spec: TableSpec, columns: list[Column], suffix: str,
                 base_suffix: str, release_id: int, refetched: list[list[int]],
                 recompute_keys: bool) -> None:
    """The base release's rows, minus those the delta replaces, plus the fetched rows."""
    target = sql.Identifier(SCHEMA, f"{spec.name}_{suffix}")
    d = Delta(spec, suffix, base_suffix, refetched)
    log.info("building %s.%s from %s and the delta", SCHEMA, f"{spec.name}_{suffix}",
             f"{spec.name}_{base_suffix}")
    old_rows = sql.SQL("(select * from {} t where not {})").format(d.base, d.replaced())
    new_rows = sql.SQL("({})").format(d.new_rows(columns))

    if spec.name == "ident":
        if recompute_keys:
            log.warning("normalize_identifier changed since the base release; recomputing "
                        "every identifier's key (slow)")
            keys = sql.SQL("normalize_identifier(t.id), simbad_namespace(t.id)")
        else:
            keys = sql.SQL("t.normalized, t.namespace")
        carried = sql.SQL("select {}, {}, t.fetched_release_id from {} t").format(
            _names(columns, "t"), keys, old_rows)
        query = sql.SQL("{} union all {}").format(
            carried, _ident_select(columns, new_rows, release_id))
        extra = sql.SQL(", normalized, namespace, fetched_release_id")
    else:
        query = sql.SQL("select {}, t.fetched_release_id from {} t union all "
                        "select {}, {}::bigint from {} t").format(
            _names(columns, "t"), old_rows, _names(columns, "t"), sql.Literal(release_id),
            new_rows)
        extra = sql.SQL(", fetched_release_id")
    conn.execute(sql.SQL("drop table if exists {}").format(target))
    conn.execute(sql.SQL("create table {} ({}{}) as {}").format(
        target, _names(columns), extra, query))


def _finish(conn: psycopg.Connection, spec: TableSpec, columns: list[Column], suffix: str, *,
            allow_empty: bool = False) -> LoadedTable:
    """Index a filled table and describe it for the release."""
    _index(conn, spec, suffix)
    physical = f"{spec.name}_{suffix}"
    counts = _local_window_counts(conn, spec, physical)
    all_columns = columns + (IDENT_EXTRAS if spec.name == "ident" else []) + [FETCHED]
    return LoadedTable(
        spec.name, physical, _numbered(all_columns), _count(conn, physical),
        allow_empty=allow_empty,
        details={"window_counts": {str(w): n for w, n in sorted(counts.items())}})


def _load_otypedef(conn: psycopg.Connection, columns: list[Column], suffix: str,
                   path: Path) -> LoadedTable:
    physical = f"otypedef_{suffix}"
    target = sql.Identifier(SCHEMA, physical)
    _create_table(conn, target, columns)
    _copy_csv(conn, target, path, columns)
    conn.execute(sql.SQL("create unique index on {} (otype)").format(target))
    return LoadedTable("otypedef", physical, _numbered(columns), _count(conn, physical))


def load_whole(conn: psycopg.Connection, columns: dict[str, list[Column]],
               files: dict[str, Path], suffix: str, release_id: int) -> list[LoadedTable]:
    """A release's tables from one whole CSV each, as a full harvest's are built: for the
    fixture database (fixture.py). A table with no file is left out."""
    loaded = []
    for spec in WINDOWED:
        if spec.name in files:
            _build_full(conn, spec, columns[spec.name], suffix, release_id, [files[spec.name]])
            loaded.append(_finish(conn, spec, columns[spec.name], suffix))
    loaded.append(_load_otypedef(conn, columns["otypedef"], suffix, files["otypedef"]))
    merges, _ = _build_merges(conn, suffix, None, "")
    loaded.append(LoadedTable("merges", merges, MERGES_COLUMNS, 0, allow_empty=True))
    _drop_staging(conn, suffix)
    return loaded


def _index(conn: psycopg.Connection, spec: TableSpec, suffix: str) -> None:
    target = sql.Identifier(SCHEMA, f"{spec.name}_{suffix}")
    for column in spec.unique:
        conn.execute(sql.SQL("create unique index on {} ({})").format(
            target, sql.Identifier(column)))
    for column in spec.indexes:
        conn.execute(sql.SQL("create index on {} ({})").format(target, sql.Identifier(column)))
    if spec.name == "ident":
        # Proper names, for canonical names in identity sync.
        conn.execute(sql.SQL("create index on {} (oidref) where namespace = 'name'").format(
            target))
        # The designations that serve as names, for name completion (refresh_name_lookup,
        # db/migrations/0024): about 62,000 of 73 million identifiers.
        conn.execute(sql.SQL(
            "create index {} on {} (oidref) "
            "where namespace in ('bayer_flamsteed', 'wolf', 'ross', 'variable_star')").format(
            sql.Identifier(f"{spec.name}_{suffix}_designations"), target))
        # The names the IAU approved, for the same table (db/migrations/0029).
        conn.execute(sql.SQL("create index {} on {} (oidref) where namespace = 'name-iau'").format(
            sql.Identifier(f"{spec.name}_{suffix}_iau_names"), target))
    if spec.name == "basic":
        # Objects with a position but no hpx (about 18,400, all older SIMBAD records; SIMBAD
        # leaves the column empty for them). sky_index.refresh() finds them through this and
        # computes their pixels, so cone search doesn't miss them.
        conn.execute(sql.SQL("create index {} on {} (oid) where hpx is null and ra is not null").format(
            sql.Identifier(f"{spec.name}_{suffix}_hpx_missing"), target))
    conn.execute(sql.SQL("analyze {}").format(target))


def _local_window_counts(conn: psycopg.Connection, spec: TableSpec,
                         physical: str) -> dict[int, int]:
    rows = conn.execute(sql.SQL(
        "select floor({key} / {w})::bigint, count(*) from {t} group by 1").format(
        key=sql.Identifier(spec.key), w=sql.Literal(WINDOW),
        t=sql.Identifier(SCHEMA, physical))).fetchall()
    return dict(rows)


def _projected_counts(conn: psycopg.Connection, d: Delta,
                      previous: dict[int, int]) -> dict[int, int]:
    """Rows per window once changed objects are replaced: the base release's counts,
    minus the base rows the changes replace, plus the rows fetched for them."""
    window = sql.Literal(WINDOW)
    key = sql.Identifier(d.spec.key)
    removed = sql.SQL("select floor(t.{key} / {w})::bigint, count(*) from {base} t "
                      "where {changed} group by 1").format(
        key=key, w=window, base=d.base, changed=d.changed())
    added = sql.SQL("select floor(t.{key} / {w})::bigint, count(*) from ({rows}) t "
                    "group by 1").format(key=key, w=window, rows=d.delta_rows([
                        Column(d.spec.key, 0, None, "bigint", None, None, None, True)]))
    counts = dict(previous)
    for w, n in conn.execute(removed).fetchall():
        counts[w] = counts.get(w, 0) - n
    for w, n in conn.execute(added).fetchall():
        counts[w] = counts.get(w, 0) + n
    return {w: n for w, n in counts.items() if n}


def _delta_matches_base(conn: psycopg.Connection, d: Delta, columns: list[Column]) -> bool:
    """True when the rows a delta would put in equal the base rows they replace."""
    old_rows = sql.SQL("select {} from {} t where {}").format(
        _names(columns, "t"), d.base, d.replaced())
    new_rows = d.new_rows(columns)
    (differs,) = conn.execute(sql.SQL(
        "select exists ({a} except all {b}) or exists ({b} except all {a})").format(
        a=old_rows, b=new_rows)).fetchone()
    return not differs


def _build_merges(conn: psycopg.Connection, suffix: str, previous_suffix: str | None,
                  release_identifier: str) -> tuple[str, int]:
    """Every object that has vanished so far: the previous list plus this release's."""
    physical = f"merges_{suffix}"
    target = sql.Identifier(SCHEMA, physical)
    _create_table(conn, target, MERGES_COLUMNS)
    conn.execute(sql.SQL("alter table {} add primary key (old_oid)").format(target))
    if previous_suffix is None:
        return physical, 0
    previous = sql.Identifier(SCHEMA, f"merges_{previous_suffix}")
    if conn.execute("select to_regclass(%s)", (f"{SCHEMA}.merges_{previous_suffix}",)
                    ).fetchone()[0]:
        conn.execute(sql.SQL("insert into {} select * from {}").format(target, previous))

    # The successor is the object that now lists the vanished object's main identifier
    # (SIMBAD keeps a merged object's identifiers), else the one that holds most of its
    # identifiers, when exactly one does.
    detected = conn.execute(sql.SQL("""
        with vanished as (
            select o.oid, o.main_id from {old_basic} o
            where not exists (select 1 from {new_basic} n where n.oid = o.oid)
        ),
        by_main as (
            select v.oid as old_oid, min(i.oidref) as new_oid, count(distinct i.oidref) as n
            from vanished v
            join {new_ident} i on i.normalized = normalize_identifier(v.main_id)
                              and regexp_replace(i.id, '\\s+', ' ', 'g')
                                  = regexp_replace(v.main_id, '\\s+', ' ', 'g')
            group by v.oid
        ),
        shared as (
            select v.oid as old_oid, n.oidref as new_oid, count(*) as shared
            from vanished v
            join {old_ident} o on o.oidref = v.oid
            join {new_ident} n on n.normalized = o.normalized and n.id = o.id
            group by v.oid, n.oidref
        ),
        by_shared as (
            select old_oid, new_oid from (
                select old_oid, new_oid,
                       rank() over (partition by old_oid order by shared desc) as rk,
                       count(*) over (partition by old_oid, shared) as tied
                from shared
            ) s
            where rk = 1 and tied = 1
        )
        insert into {target} (old_oid, new_oid, old_main_id, method, detected_in)
        select v.oid,
               case when m.n = 1 then m.new_oid else s.new_oid end,
               v.main_id,
               case when m.n = 1 then 'main_id'
                    when s.new_oid is not null then 'shared_identifiers'
                    else 'deleted' end,
               {release}
        from vanished v
        left join by_main m on m.old_oid = v.oid
        left join by_shared s on s.old_oid = v.oid
        on conflict (old_oid) do nothing
    """).format(
        old_basic=sql.Identifier(SCHEMA, f"basic_{previous_suffix}"),
        new_basic=sql.Identifier(SCHEMA, f"basic_{suffix}"),
        old_ident=sql.Identifier(SCHEMA, f"ident_{previous_suffix}"),
        new_ident=sql.Identifier(SCHEMA, f"ident_{suffix}"),
        target=target, release=sql.Literal(release_identifier))).rowcount
    if detected:
        log.info("%d objects vanished from SIMBAD since the previous release", detected)
    return physical, detected
