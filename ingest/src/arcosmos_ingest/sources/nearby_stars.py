"""Nearby stars: one table for 3D proximity search, built from CNS5 and GCNS.

Which rows go in:
  - Every CNS5 object. CNS5 is authoritative inside its 25 pc volume: its authors
    removed spurious sources and added bright stars and companions Gaia misses.
  - GCNS objects beyond CNS5's volume (parallax below 40 mas) whose Gaia source is not
    already in CNS5. GCNS objects inside 25 pc that CNS5 left out are excluded, and
    the count is recorded with the release.
  - About 670 CNS5 objects carry no Gaia ID (Hipparcos or ground-based astrometry), so
    a GCNS row can be the same object under no shared ID. Each such CNS5 position is
    propagated to Gaia's epoch 2016.0 with its proper motion. A GCNS row within 1 arcsec
    whose parallax agrees within 3 sigma is the same object and is dropped. Pairs within
    60 arcsec that agree in parallax but not in position (often a binary that Hipparcos
    saw as one source, or a wide companion) are kept and listed with the release.

Positions are heliocentric Cartesian, in parsecs, with axes aligned to ICRS: x toward
RA 0 Dec 0, y toward RA 90 deg Dec 0, z toward the north celestial pole. Distance is
1000 / parallax. The Sun (CNS5 0) sits at the origin. Each row keeps the epoch of its
published position: CNS5 mixes epochs from 1991.25 to 2017.97, which moves a star by
well under 0.01 pc at these distances, so positions aren't propagated.

Photometry is Gaia's G, BP and RP as each catalog publishes them. CNS5 rows also carry
CNS5's G and G - RP estimated from Hipparcos photometry, kept apart from Gaia's: they are
what the bright stars Gaia has no G for (Sirius A, Vega, Altair) have instead.

Every row records the catalog, release and raw-file row it came from.
"""

from __future__ import annotations

import hashlib
import json
import logging
from dataclasses import dataclass

import psycopg
from psycopg import sql

from .. import releases
from ..config import Config
from ..pgload import table_suffix
from ..pipeline import LoadedTable, Snapshot
from ..releases import CatalogInfo, Column, IngestError
from .cds_catalogs import CNS5, GCNS

log = logging.getLogger(__name__)

# Bump when the selection rule or the columns change, so the table is rebuilt.
# 2: CNS5's G and G - RP from Hipparcos.
BUILD_VERSION = 2
# CNS5's volume: 25 pc, as a parallax.
CNS5_LIMIT_MAS = 40.0
# Matching CNS5 objects that lack a Gaia ID against GCNS, at Gaia's epoch.
GAIA_EPOCH = 2016.0
SAME_OBJECT_ARCSEC = 1.0
NEAR_PAIR_ARCSEC = 60.0
MAX_PARALLAX_SIGMA = 3.0

# (name, type, unit, description)
COLUMNS: list[tuple[str, str, str | None, str]] = [
    ("source_catalog_id", "text not null", None, "Catalog the row comes from: cns5 or gcns"),
    ("source_release_id", "bigint not null", None, "catalog_releases.id of that catalog's release"),
    ("source_row", "integer not null", None, "Row in that release's raw data file"),
    ("cns5_id", "integer", None, "CNS5 designation"),
    ("gj", "text", None, "Gliese-Jahreiss number"),
    ("component", "text", None, "Component suffix within a multiple system"),
    ("hip", "integer", None, "Hipparcos identifier"),
    ("gaia_dr3_source_id", "bigint", None,
     "Gaia DR3 source_id (EDR3 and DR3 share one source list)"),
    ("ra_deg", "double precision", "deg", "Right ascension at coord_epoch"),
    ("dec_deg", "double precision", "deg", "Declination at coord_epoch"),
    ("coord_epoch", "double precision", "yr", "Julian year of the published position"),
    ("parallax_mas", "double precision", "mas", "Trigonometric parallax"),
    ("parallax_error_mas", "double precision", "mas", "Parallax uncertainty"),
    ("pmra_mas_yr", "double precision", "mas/yr", "Proper motion in RA, multiplied by cos(Dec)"),
    ("pmra_error_mas_yr", "double precision", "mas/yr", "Uncertainty of pmra_mas_yr"),
    ("pmdec_mas_yr", "double precision", "mas/yr", "Proper motion in Dec"),
    ("pmdec_error_mas_yr", "double precision", "mas/yr", "Uncertainty of pmdec_mas_yr"),
    ("radial_velocity_km_s", "double precision", "km/s", "Radial velocity"),
    ("radial_velocity_error_km_s", "double precision", "km/s", "Radial velocity uncertainty"),
    ("g_mag", "double precision", "mag", "Gaia G magnitude"),
    ("g_mag_error", "double precision", "mag", "G magnitude uncertainty (CNS5 rows only)"),
    ("bp_mag", "double precision", "mag", "Gaia BP magnitude"),
    ("rp_mag", "double precision", "mag", "Gaia RP magnitude"),
    ("g_mag_from_hip", "double precision", "mag",
     "G estimated from Hipparcos Hp (CNS5 GHIPmag), not a Gaia measurement (CNS5 rows only)"),
    ("g_mag_from_hip_error", "double precision", "mag", "Uncertainty of g_mag_from_hip"),
    ("g_rp_from_hip", "double precision", "mag",
     "G - RP colour computed from Hipparcos V and I (CNS5 G-RPHIP; CNS5 rows only)"),
    ("g_rp_from_hip_error", "double precision", "mag", "Uncertainty of g_rp_from_hip"),
    ("distance_pc", "double precision not null", "pc", "1000 / parallax_mas; 0 for the Sun"),
    ("x_pc", "double precision not null", "pc", "Toward RA 0, Dec 0"),
    ("y_pc", "double precision not null", "pc", "Toward RA 90 deg, Dec 0"),
    ("z_pc", "double precision not null", "pc", "Toward the north celestial pole"),
]
POSITION = ("position", "cube", "pc", "Point (x_pc, y_pc, z_pc), GiST-indexed for 3D search")

INSERT_COLUMNS = sql.SQL(", ").join(sql.Identifier(name) for name, *_ in COLUMNS)

CNS5_ROWS = """
    select 'cns5', {release}, c.source_row, c."CNS5", c."GJ", c."Comp", c."HIP", c."GaiaDR3",
           c."RAdeg", c."DEdeg", c."Epoch", c."plx", c."e_plx",
           c."pmRA", c."e_pmRA", c."pmDE", c."e_pmDE", c."RV", c."e_RV",
           c."Gmag", c."e_Gmag", c."BPmag", c."RPmag",
           c."GHIPmag", c."e_GHIPmag", c."G-RPHIP", c."e_G-RPHIP",
           p.d,
           case when c."CNS5" = 0 then 0 else p.d * cosd(c."DEdeg") * cosd(c."RAdeg") end,
           case when c."CNS5" = 0 then 0 else p.d * cosd(c."DEdeg") * sind(c."RAdeg") end,
           case when c."CNS5" = 0 then 0 else p.d * sind(c."DEdeg") end
    from {cns5} c
    cross join lateral (
        select case when c."CNS5" = 0 then 0.0 else 1000.0 / c."plx" end as d
    ) p
    where c."CNS5" = 0 or c."plx" > 0
"""

# GCNS positions are ICRS at epoch 2016.0 (Gaia EDR3), per its ReadMe.
GCNS_ROWS = """
    select 'gcns', {release}, g.source_row, null, null, null, null, g."GaiaEDR3",
           g."RAdeg", g."DEdeg", 2016.0, g."Plx", g."e_Plx",
           g."pmRA", g."e_pmRA", g."pmDE", g."e_pmDE", g."RV", g."e_RV",
           g."Gmag", null, g."BPmag", g."RPmag",
           null, null, null, null,
           1000.0 / g."Plx",
           (1000.0 / g."Plx") * cosd(g."DEdeg") * cosd(g."RAdeg"),
           (1000.0 / g."Plx") * cosd(g."DEdeg") * sind(g."RAdeg"),
           (1000.0 / g."Plx") * sind(g."DEdeg")
    from {gcns} g
    where g."Plx" < {limit}
      and not exists (select 1 from {cns5} c where c."GaiaDR3" = g."GaiaEDR3")
"""

# CNS5 objects without a Gaia ID, propagated to Gaia's epoch, against GCNS rows in a
# narrow declination band (index-assisted), then exact separation and parallax checks.
POSITION_PAIRS = """
    with c as (
        select cns5_id, parallax_mas, parallax_error_mas,
               ra_deg + pmra_mas_yr / greatest(cosd(dec_deg), 1e-6)
                   * ({epoch} - coord_epoch) / 3.6e6 as ra_at_epoch,
               dec_deg + pmdec_mas_yr * ({epoch} - coord_epoch) / 3.6e6 as dec_at_epoch
        from {target}
        where source_catalog_id = 'cns5' and gaia_dr3_source_id is null and distance_pc > 0
          and pmra_mas_yr is not null and pmdec_mas_yr is not null and coord_epoch is not null
    ),
    pairs as (
        select c.cns5_id, g.source_row as gcns_row, g.gaia_dr3_source_id,
               2 * asind(sqrt(
                   power(sind((g.dec_deg - c.dec_at_epoch) / 2), 2)
                   + cosd(c.dec_at_epoch) * cosd(g.dec_deg)
                     * power(sind((g.ra_deg - c.ra_at_epoch) / 2), 2)
               )) * 3600 as separation_arcsec,
               abs(c.parallax_mas - g.parallax_mas) / nullif(sqrt(
                   power(coalesce(c.parallax_error_mas, 0), 2)
                   + power(coalesce(g.parallax_error_mas, 0), 2)), 0) as parallax_sigma
        from c
        join {target} g on g.source_catalog_id = 'gcns'
         and g.dec_deg between c.dec_at_epoch - {window} and c.dec_at_epoch + {window}
    )
    select cns5_id, gcns_row, gaia_dr3_source_id, separation_arcsec, parallax_sigma
    from pairs
    where separation_arcsec < {near} and parallax_sigma < {max_sigma}
    order by separation_arcsec
"""


@dataclass(frozen=True)
class NearbyStars:
    catalog: CatalogInfo = CatalogInfo(
        id="nearby-stars",
        name="Nearby stars",
        provider="Arcosmos, derived from CNS5 and GCNS",
        hosting_tier="hosted",
        description=(
            "Stars and brown dwarfs near the Sun with heliocentric Cartesian positions for 3D "
            "search: CNS5 within 25 pc, GCNS beyond it to about 100 pc."
        ),
        citation="Cite the source catalogs: CNS5 (Golovin et al. 2023, A&A 670, A19) and "
                 "GCNS (Gaia Collaboration, Smart et al. 2021, A&A 649, A6).",
    )
    pg_schema: str = "nearby"
    schema_version: int = BUILD_VERSION

    def snapshot(self, cfg: Config, conn: psycopg.Connection, *, release: str | None,
                 refresh: bool) -> Snapshot:
        inputs = {}
        for source in (CNS5, GCNS):
            active = releases.active_release(conn, source.catalog.id)
            if not active:
                raise IngestError(f"No active {source.catalog.id} release. "
                                  f"Run `pnpm ingest {source.catalog.id}` first.")
            inputs[source.catalog.id] = {
                "release_id": active["id"],
                "release_identifier": active["release_identifier"],
                "content_sha256": active["content_sha256"],
            }
        fingerprint = json.dumps({"inputs": inputs, "build_version": BUILD_VERSION},
                                 sort_keys=True)
        identifier = release or ".".join(
            f"{name}-{i['release_identifier']}" for name, i in inputs.items()
        ) + f".v{BUILD_VERSION}"
        return Snapshot(
            release_identifier=identifier,
            content_sha256=hashlib.sha256(fingerprint.encode("utf-8")).hexdigest(),
            metadata={"inputs": inputs, "build_version": BUILD_VERSION,
                      "cns5_limit_mas": CNS5_LIMIT_MAS},
        )

    def load(self, conn: psycopg.Connection, snapshot: Snapshot,
             suffix: str) -> list[LoadedTable]:
        inputs = snapshot.metadata["inputs"]
        cns5 = sql.Identifier(
            CNS5.pg_schema,
            f"{CNS5.tables[0].name}_{table_suffix(inputs['cns5']['release_identifier'])}")
        gcns = sql.Identifier(
            GCNS.pg_schema,
            f"{GCNS.tables[0].name}_{table_suffix(inputs['gcns']['release_identifier'])}")
        physical = f"stars_{suffix}"
        target = sql.Identifier(self.pg_schema, physical)
        log.info("building %s.%s", self.pg_schema, physical)

        conn.execute(sql.SQL("drop table if exists {}").format(target))
        definitions = [sql.SQL("{} {}").format(sql.Identifier(name), sql.SQL(pg_type))
                       for name, pg_type, *_ in COLUMNS]
        definitions.append(sql.SQL(
            "position cube not null generated always as (cube(array[x_pc, y_pc, z_pc])) stored"))
        conn.execute(sql.SQL("create table {} ({})").format(
            target, sql.SQL(", ").join(definitions)))

        conn.execute(sql.SQL("insert into {} ({}) " + CNS5_ROWS).format(
            target, INSERT_COLUMNS, release=sql.Literal(inputs["cns5"]["release_id"]), cns5=cns5))
        conn.execute(sql.SQL("insert into {} ({}) " + GCNS_ROWS).format(
            target, INSERT_COLUMNS, release=sql.Literal(inputs["gcns"]["release_id"]),
            gcns=gcns, cns5=cns5, limit=sql.Literal(CNS5_LIMIT_MAS)))

        conn.execute(sql.SQL("create index on {} (dec_deg)").format(target))
        position_matches, near_pairs = self._match_by_position(conn, target)

        for statement in (
            "create index on {} using gist (position)",
            "create unique index on {} (source_catalog_id, source_row)",
            "create unique index on {} (gaia_dr3_source_id) where gaia_dr3_source_id is not null",
            "create index on {} (hip)",
            "create index on {} (cns5_id)",
            "analyze {}",
        ):
            conn.execute(sql.SQL(statement).format(target))

        stats = self._selection_stats(conn, target, cns5, gcns)
        stats["gcns_same_object_by_position"] = len(position_matches)
        log.info("selection: %s", ", ".join(f"{k}={v:,}" for k, v in stats.items()))
        if near_pairs:
            log.info("kept %d near pairs that may be the same object or companions; "
                     "listed in the release metadata", len(near_pairs))
        (count,) = conn.execute(sql.SQL("select count(*) from {}").format(target)).fetchone()

        columns = [
            Column(name=name, ordinal=ordinal, upstream_datatype=None,
                   pg_type=pg_type.removesuffix(" not null"), unit=unit, ucd=None,
                   description=description, documented=True)
            for ordinal, (name, pg_type, unit, description) in enumerate(
                [*COLUMNS, POSITION], start=1)
        ]
        details = {**stats, "position_matches": position_matches,
                   "near_pairs_kept": near_pairs}
        return [LoadedTable("stars", physical, columns, count, details=details)]

    def _match_by_position(self, conn: psycopg.Connection, target: sql.Identifier,
                           ) -> tuple[list[dict], list[dict]]:
        """Drop GCNS rows that are CNS5 objects lacking a Gaia ID; return matches and near pairs."""
        rows = conn.execute(sql.SQL(POSITION_PAIRS).format(
            target=target,
            epoch=sql.Literal(GAIA_EPOCH),
            window=sql.Literal(NEAR_PAIR_ARCSEC / 3600),
            near=sql.Literal(NEAR_PAIR_ARCSEC),
            max_sigma=sql.Literal(MAX_PARALLAX_SIGMA),
        )).fetchall()

        def describe(row: tuple) -> dict:
            cns5_id, _, gaia_id, separation, sigma = row
            return {"cns5_id": cns5_id, "gaia_dr3_source_id": gaia_id,
                    "separation_arcsec": round(separation, 3),
                    "parallax_difference_sigma": round(sigma, 2)}

        same = [r for r in rows if r[3] < SAME_OBJECT_ARCSEC]
        near = [r for r in rows if r[3] >= SAME_OBJECT_ARCSEC]
        if same:
            conn.execute(sql.SQL(
                "delete from {} where source_catalog_id = 'gcns' and source_row = any(%s)"
            ).format(target), ([r[1] for r in same],))
        return [describe(r) for r in same], [describe(r) for r in near]

    def _selection_stats(self, conn: psycopg.Connection, target: sql.Identifier,
                         cns5: sql.Identifier, gcns: sql.Identifier) -> dict[str, int]:
        (from_cns5, from_gcns, cns5_without_parallax, gcns_in_cns5,
         gcns_inside_25pc_not_in_cns5) = conn.execute(sql.SQL(
            """
            select
                (select count(*) from {target} where source_catalog_id = 'cns5'),
                (select count(*) from {target} where source_catalog_id = 'gcns'),
                (select count(*) from {cns5} c
                    where c."CNS5" <> 0 and coalesce(c."plx", 0) <= 0),
                (select count(*) from {gcns} g
                    where exists (select 1 from {cns5} c where c."GaiaDR3" = g."GaiaEDR3")),
                (select count(*) from {gcns} g where g."Plx" >= {limit}
                    and not exists (select 1 from {cns5} c where c."GaiaDR3" = g."GaiaEDR3"))
            """
        ).format(target=target, cns5=cns5, gcns=gcns,
                 limit=sql.Literal(CNS5_LIMIT_MAS))).fetchone()
        return {
            "from_cns5": from_cns5,
            "from_gcns": from_gcns,
            "cns5_without_usable_parallax": cns5_without_parallax,
            "gcns_already_in_cns5": gcns_in_cns5,
            "gcns_inside_25pc_excluded": gcns_inside_25pc_not_in_cns5,
        }

    def validate(self, conn: psycopg.Connection, snapshot: Snapshot,
                 tables: list[LoadedTable]) -> list[str]:
        target = sql.Identifier(self.pg_schema, tables[0].physical)
        (at_origin,) = conn.execute(sql.SQL(
            "select count(*) from {} where distance_pc = 0").format(target)).fetchone()
        problems = []
        if at_origin != 1:
            problems.append(f"expected exactly one object (the Sun) at the origin, "
                            f"found {at_origin}")
        return problems


JOB = NearbyStars()
