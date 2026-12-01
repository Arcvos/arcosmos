"""Catalogs hosted in full from CDS (VizieR): the original ReadMe and data files.

Each catalog's ReadMe and data files are downloaded as deposited, retained, and
loaded with the CDS labels as column names (quoted where needed, e.g. "e_(G-RP)r"),
so a raw table matches its VizieR documentation one to one. Derived tables use our
own names.

CDS's main archive is tried first. If it is unreachable, mirrors are tried in order,
and all of a catalog's files come from the same host.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import httpx
import psycopg
from psycopg import sql

from .. import cds
from ..config import Config
from ..downloads import DownloadedFile, fetch, http_client
from ..pgload import load_csv
from ..pipeline import LoadedTable, Snapshot, content_sha256, downloaded_snapshot
from ..releases import CatalogInfo, Column, IngestError

log = logging.getLogger(__name__)

MIRRORS = (
    "https://cdsarc.cds.unistra.fr/ftp/",  # CDS, Strasbourg
    "http://vizier.nao.ac.jp/ftp/cats/",   # NAOJ, Tokyo (HTTP only)
    "https://vizier.cfa.harvard.edu/ftp/cats/",  # CfA, Harvard
)
README = "ReadMe"

VIZIER_ACKNOWLEDGEMENT = (
    "This research has made use of the VizieR catalogue access tool, CDS, Strasbourg, "
    "France (DOI: 10.26093/cds/vizier)."
)
GAIA_ACKNOWLEDGEMENT = (
    "This work has made use of data from the European Space Agency (ESA) mission Gaia "
    "(https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis "
    "Consortium (DPAC, https://www.cosmos.esa.int/web/gaia/dpac/consortium). Funding for the "
    "DPAC has been provided by national institutions, in particular the institutions "
    "participating in the Gaia Multilateral Agreement."
)


@dataclass(frozen=True)
class CdsTable:
    name: str                      # view name in the catalog's schema
    file: str                      # data file as the ReadMe names it
    unique: tuple[str, ...] = ()
    indexed: tuple[str, ...] = ()


@dataclass(frozen=True)
class CdsCatalog:
    catalog: CatalogInfo
    vizier_id: str
    pg_schema: str
    tables: tuple[CdsTable, ...]
    schema_version: int = 1

    def snapshot(self, cfg: Config, conn: psycopg.Connection, *, release: str | None,
                 refresh: bool) -> Snapshot:
        identifier = release or datetime.now(UTC).date().isoformat()
        workdir = cfg.data_dir / "downloads" / self.catalog.id / identifier
        files, extra = downloaded_snapshot(workdir, refresh, self._download)
        return Snapshot(
            release_identifier=identifier,
            content_sha256=content_sha256(files),
            source_url=f"{extra['host']}{self.vizier_id}/",
            retrieved_at=max(f.retrieved_at for f in files),
            files=files,
            metadata={"vizier_id": self.vizier_id, "host": extra["host"]},
        )

    def _download(self, workdir: Path) -> tuple[list[DownloadedFile], dict]:
        with http_client(connect_timeout=10.0) as client:
            host, readme = self._first_reachable_readme(client, workdir)
            files = [readme]
            for table in self.tables:
                files.append(self._fetch_data_file(client, host, table.file, workdir))
        if host.startswith("http://"):
            log.warning("downloaded over plain HTTP from %s. Checksums are recorded, but this "
                        "copy hasn't been compared with CDS's own.", host)
        return files, {"host": host}

    def _first_reachable_readme(self, client: httpx.Client,
                                workdir: Path) -> tuple[str, DownloadedFile]:
        failures = []
        for host in MIRRORS:
            try:
                return host, fetch(client, f"{host}{self.vizier_id}/{README}",
                                   workdir / README, attempts=2)
            except httpx.HTTPError as exc:
                log.warning("%s unavailable: %s", host, exc)
                failures.append(f"{host}: {exc}")
        raise IngestError(
            f"No CDS host served {self.vizier_id}: {'; '.join(failures)}. To load files "
            f"downloaded earlier, pass --release with the name of their folder under "
            f"data/downloads/{self.catalog.id}/."
        )

    def _fetch_data_file(self, client: httpx.Client, host: str, name: str,
                         workdir: Path) -> DownloadedFile:
        # CDS keeps larger files gzipped, while the ReadMe names them without .gz.
        try:
            return fetch(client, f"{host}{self.vizier_id}/{name}", workdir / name)
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code != 404:
                raise
        return fetch(client, f"{host}{self.vizier_id}/{name}.gz", workdir / f"{name}.gz")

    def load(self, conn: psycopg.Connection, snapshot: Snapshot,
             suffix: str) -> list[LoadedTable]:
        workdir = snapshot.files[0].path.parent
        readme = cds.parse_readme(workdir / README)
        by_name = {f.name: f for f in snapshot.files}

        loaded = []
        for table in self.tables:
            data = by_name.get(table.file) or by_name.get(f"{table.file}.gz")
            fields = readme.fields.get(table.file)
            declared = readme.files.get(table.file)
            if data is None or fields is None or declared is None:
                raise IngestError(f"The ReadMe doesn't describe {table.file}.")

            converted = workdir / f"{table.name}.load.csv"
            try:
                conversion = cds.to_csv(data.path, fields, converted)
                if conversion.max_line_length > declared.lrecl:
                    raise IngestError(
                        f"{data.name} has lines of {conversion.max_line_length} characters; "
                        f"the ReadMe declares {declared.lrecl}."
                    )
                if conversion.inexact:
                    log.info("%s: kept as exact decimals (more digits than a float64 holds): %s",
                             table.name, ", ".join(sorted(conversion.inexact)))
                columns = [
                    Column(
                        name=f.label,
                        ordinal=ordinal,
                        upstream_datatype=f.fmt,
                        pg_type="numeric" if f.label in conversion.inexact else f.pg_type(),
                        unit=f.unit,
                        ucd=None,
                        description=f.description or None,
                        documented=True,
                        details=f.details() | (
                            {"exact_decimal": True} if f.label in conversion.inexact else {}),
                    )
                    for ordinal, f in enumerate(fields, start=1)
                ]
                physical = f"{table.name}_{suffix}"
                count = load_csv(conn, self.pg_schema, physical, columns, converted,
                                 unique=table.unique, indexed=table.indexed)
            finally:
                converted.unlink(missing_ok=True)
            loaded.append(LoadedTable(table.name, physical, columns, count,
                                      source_file=data.name))
        return loaded

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]:
        readme = cds.parse_readme(snapshot.files[0].path.parent / README)
        specs = {t.name: t for t in self.tables}
        problems = []
        for loaded in tables:
            spec = specs[loaded.name]
            declared = readme.files[spec.file].records
            if declared is not None and loaded.row_count != declared:
                problems.append(f"{loaded.name} loaded {loaded.row_count:,} rows but the ReadMe "
                                f"declares {declared:,}")
            # Values outside the ReadMe's stated limits mean a misread byte range.
            for f in readme.fields[spec.file]:
                bounds = f.numeric_limits()
                if not bounds:
                    continue
                lo, hi = bounds
                column = sql.Identifier(f.label)
                conditions = []
                if lo is not None:
                    conditions.append(sql.SQL("{} < {}").format(column, sql.Literal(lo)))
                if hi is not None:
                    conditions.append(sql.SQL("{} > {}").format(column, sql.Literal(hi)))
                (outside,) = conn.execute(sql.SQL("select count(*) from {} where {}").format(
                    sql.Identifier(self.pg_schema, loaded.physical),
                    sql.SQL(" or ").join(conditions),
                )).fetchone()
                if outside:
                    problems.append(f"{loaded.name}.{f.label}: {outside} values outside the "
                                    f"ReadMe's limits [{'/'.join(f.limits)}]")
        return problems


CNS5 = CdsCatalog(
    catalog=CatalogInfo(
        id="cns5",
        name="Fifth Catalogue of Nearby Stars (CNS5)",
        provider="Golovin et al. 2023, A&A 670, A19, via CDS VizieR",
        hosting_tier="hosted",
        description=(
            "All known stars and brown dwarfs within 25 pc of the Sun, compiled from Gaia "
            "EDR3, Hipparcos and ground-based infrared parallaxes."
        ),
        homepage_url="https://cdsarc.cds.unistra.fr/viz-bin/cat/J/A+A/670/A19",
        citation=f"Golovin A. et al. 2023, A&A 670, A19 (2023A&A...670A..19G). "
                 f"{VIZIER_ACKNOWLEDGEMENT}",
    ),
    vizier_id="J/A+A/670/A19",
    pg_schema="cns5",
    tables=(CdsTable("stars", "cns5.dat", unique=("CNS5",), indexed=("GaiaDR3", "HIP", "GJ")),),
)

GCNS = CdsCatalog(
    catalog=CatalogInfo(
        id="gcns",
        name="Gaia Catalogue of Nearby Stars (GCNS)",
        provider="Gaia Collaboration, Smart et al. 2021, A&A 649, A6, via CDS VizieR",
        hosting_tier="hosted",
        description=(
            "Gaia EDR3 sources likely within 100 pc of the Sun, cleaned of spurious "
            "astrometric solutions (the 'selected' table, table1c)."
        ),
        homepage_url="https://cdsarc.cds.unistra.fr/viz-bin/cat/J/A+A/649/A6",
        citation=f"Gaia Collaboration, Smart R.L. et al. 2021, A&A 649, A6 "
                 f"(2021A&A...649A...6G). {GAIA_ACKNOWLEDGEMENT} {VIZIER_ACKNOWLEDGEMENT}",
    ),
    vizier_id="J/A+A/649/A6",
    pg_schema="gcns",
    tables=(CdsTable("selected", "table1c.dat", unique=("GaiaEDR3",)),),
)

# One row per published measurement, so a star (ID1, the catalog's normalised star name)
# has as many rows as it has measurements. No column, or set of columns, identifies a row.
# JMMC keeps a newer version at jmdc.jmmc.fr; this is the copy CDS holds (2021).
JMDC = CdsCatalog(
    catalog=CatalogInfo(
        id="jmdc",
        name="JMMC Measured Stellar Diameters Catalogue (JMDC)",
        provider="Duvert 2016, JMMC, via CDS VizieR",
        hosting_tier="hosted",
        description=(
            "Angular diameters of stars measured directly, by optical interferometry, "
            "intensity interferometry and lunar occultation, as published since Michelson's "
            "first measurements. One row per published measurement."
        ),
        homepage_url="https://cdsarc.cds.unistra.fr/viz-bin/cat/II/345",
        citation=f"Duvert G. 2016, VizieR Online Data Catalog II/345 (2016yCat.2345....0D), "
                 f"introduced in Chelli A., Duvert G. et al. 2016, A&A 589, A112 "
                 f"(2016A&A...589A.112C). {VIZIER_ACKNOWLEDGEMENT}",
    ),
    vizier_id="II/345",
    pg_schema="jmdc",
    tables=(CdsTable("diameters", "jmdc.dat", indexed=("ID1",)),),
)

# JSDC: angular diameters estimated, not measured, for nearly every Hipparcos and Tycho
# star with a spectral type in SIMBAD. Each is the mean of estimates from several pairs of
# magnitudes, through surface-brightness relations calibrated on JMDC (Chelli et al. 2016).
# One row per star, keyed by Name: SIMBAD's main identifier for the brightest stars ('* alf
# Ori'), else HD, TYC, BD and so on. e_LDD includes 2% added for the method's biases, and
# LDDCHI is how far the pairs' estimates disagree (below 2 for most stars).
JSDC = CdsCatalog(
    catalog=CatalogInfo(
        id="jsdc",
        name="JMMC Stellar Diameters Catalogue (JSDC), version 2",
        provider="Bourges et al. 2017, JMMC, via CDS VizieR",
        hosting_tier="hosted",
        description=(
            "Angular diameters of 465,877 stars estimated from their photometry and spectral "
            "type, through surface-brightness relations calibrated on measured diameters: "
            "nearly every Hipparcos and Tycho star that SIMBAD gives a spectral type. "
            "Estimates, not measurements."
        ),
        homepage_url="https://cdsarc.cds.unistra.fr/viz-bin/cat/II/346",
        citation=f"Bourges L., Mella G., Lafrasse S. et al. 2017, VizieR Online Data Catalog "
                 f"II/346 (2017yCat.2346....0B), with the method of Chelli A., Duvert G. et al. "
                 f"2016, A&A 589, A112 (2016A&A...589A.112C). {VIZIER_ACKNOWLEDGEMENT}",
    ),
    vizier_id="II/346",
    pg_schema="jsdc",
    tables=(CdsTable("stars", "jsdc_v2.dat", unique=("Name",)),),
)

# The new reduction of the Hipparcos raw data (van Leeuwen 2007): one row per star, keyed by
# its HIP number. Its astrometry replaces the 1997 catalogue's; its photometry (Hp, B-V,
# V-I) is the 1997 catalogue's, repeated. Positions are in radians, at epoch J1991.25.
# It holds what Gaia lacks: parallaxes and magnitudes of the stars too bright for Gaia.
HIPPARCOS = CdsCatalog(
    catalog=CatalogInfo(
        id="hipparcos",
        name="Hipparcos, the New Reduction",
        provider="van Leeuwen 2007, A&A 474, 653, via CDS VizieR",
        hosting_tier="hosted",
        description=(
            "Astrometry of the 117,955 Hipparcos stars from the 2007 re-reduction of the "
            "satellite's raw data, with the mission's Hp magnitudes and B-V and V-I colors: "
            "parallaxes for nearly every star visible to the naked eye, the brightest "
            "included, which saturate Gaia."
        ),
        homepage_url="https://cdsarc.cds.unistra.fr/viz-bin/cat/I/311",
        citation=f"van Leeuwen F. 2007, A&A 474, 653 (2007A&A...474..653V). "
                 f"{VIZIER_ACKNOWLEDGEMENT}",
    ),
    vizier_id="I/311",
    pg_schema="hipparcos",
    tables=(CdsTable("stars", "hip2.dat", unique=("HIP",), indexed=("Hpmag",)),),
)
