from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path
from datetime import UTC, datetime

from psycopg.rows import dict_row

from . import (client_keys, fixture, gaia_dr4, gaia_octree, gaia_octree_upload, gaia_release,
               gaia_slice, gaia_tiles, growth, identity, instructors, pipeline, planet_hosts, plans,
               restore_check, sky_index)
from .client_keys import ClientKeyError
from .plans import PlanError
from .config import Config, ConfigError, load_config
from .db import MigrationError, connect, migrate
from .rawstore import RawStoreError
from .releases import IngestError
from .sources import (cds_catalogs, gaia_dr4_candidates, literature, names,
                      nasa_exoplanet_archive, nearby_stars, simbad, solar_system)
from .tap import TapError

# Command name -> (job, help). Run order for nearby stars: cns5, gcns, nearby-stars.
JOBS = {
    "nea": (nasa_exoplanet_archive.JOB, "snapshot the NASA Exoplanet Archive"),
    "cns5": (cds_catalogs.CNS5, "load CNS5, the Fifth Catalogue of Nearby Stars (25 pc)"),
    "gcns": (cds_catalogs.GCNS, "load GCNS, the Gaia Catalogue of Nearby Stars (100 pc)"),
    "nearby-stars": (nearby_stars.JOB,
                     "build the 3D nearby-stars table from the active CNS5 and GCNS releases"),
    "jmdc": (cds_catalogs.JMDC, "load JMDC, the JMMC Measured Stellar Diameters Catalogue"),
    "jsdc": (cds_catalogs.JSDC,
             "load JSDC, the JMMC Stellar Diameters Catalogue: estimated diameters"),
    "literature": (literature.JOB,
                   "load the literature compilation (ingest/curated/literature.toml)"),
    "names": (names.JOB, "load the curated names (ingest/curated/names.toml)"),
    "hipparcos": (cds_catalogs.HIPPARCOS,
                  "load Hipparcos, the New Reduction (van Leeuwen 2007): the bright stars"),
    "solar-system": (solar_system.JOB,
                     "load the Solar System compilation (ingest/curated/solar_system.toml)"),
    "gaia-dr4-candidates": (gaia_dr4_candidates.JOB,
                            "load Gaia DR4's exoplanet candidates, with their orbits, masses, "
                            "transits and hosts (reads ESA's files and the DR4 build on R2)"),
}


def _utc(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%d %H:%M UTC")


def _status(database_url: str) -> None:
    with connect(database_url) as conn, conn.cursor(row_factory=dict_row) as cur:
        releases = cur.execute(
            """
            select r.catalog_id, r.release_identifier, r.status, r.row_counts, r.activated_at
            from catalog_releases r
            order by r.catalog_id, r.id desc
            """
        ).fetchall()
        runs = cur.execute(
            """
            select id, coalesce(catalog_id, job) as catalog_id, status, started_at,
                   finished_at, error
            from ingestion_runs order by id desc limit 8
            """
        ).fetchall()

    print("Releases")
    if not releases:
        print("  (none)")
    for r in releases:
        counts = ", ".join(f"{k}={v:,}" for k, v in (r["row_counts"] or {}).items())
        activated = _utc(r["activated_at"]) if r["activated_at"] else ""
        print(f"  {r['catalog_id']:<24} {r['release_identifier']:<36} {r['status']:<11} "
              f"{activated:<21} {counts}")
    print("Recent runs")
    for r in runs:
        line = f"  #{r['id']:<4} {r['catalog_id']:<24} {r['status']:<10} {_utc(r['started_at'])}"
        if r["error"]:
            line += f"  {r['error'][:120]}"
        print(line)


def _resolve(database_url: str, name: str) -> None:
    with connect(database_url) as conn, conn.cursor(row_factory=dict_row) as cur:
        (key,) = cur.execute("select normalize_identifier(%s) as k", (name,)).fetchone().values()
        candidates = cur.execute("select * from resolve_identifier(%s)", (name,)).fetchall()
        print(f"{name!r} -> lookup key {key!r}")
        if not candidates:
            print("  no match")
        for c in candidates:
            print(f"  {c['canonical_name']:<28} {c['object_type'] or 'unclassified':<12} "
                  f"confidence {c['confidence']:.2f}  via {c['namespace']} "
                  f"{c['matched_identifier']!r} ({c['source_catalog_id']}, {c['method']})  "
                  f"{c['object_id']}")


def _client_key(database_url: str, name: str) -> None:
    with connect(database_url) as conn:
        key = client_keys.create_or_rotate(conn, name)
    # Only the key itself goes to stdout, so it can be piped (e.g. into `wrangler secret put`).
    revoked = f" Revoked {', '.join(key.revoked_prefixes)}." if key.revoked_prefixes else ""
    print(f"Created {key.prefix}... for first-party client {key.client} (id {key.id}).{revoked}",
          file=sys.stderr)
    print("This is the only time the key is shown. Store it as the client's ARCOSMOS_API_KEY.",
          file=sys.stderr)
    print(key.secret)


def _plan(database_url: str, account: str, plan: str | None) -> None:
    with connect(database_url) as conn:
        if plan is None:
            current = plans.find_account(conn, account)
        else:
            before, current = plans.set_plan(conn, account, plan)
            moved = ("already on" if before.plan == current.plan
                     else f"moved from {before.plan_name} to")
            print(f"{current.name} ({current.id}) {moved} {current.plan_name}.", file=sys.stderr)
    print(f"{current.name} ({current.id}): {current.plan_name} ({current.plan}), "
          f"{current.used:,} of {current.monthly_requests:,} requests used this month (UTC), "
          f"up to {current.max_active_keys} keys.")


def _instructor(database_url: str, account: str | None, *, name: str | None,
                school: str | None, revoke: bool) -> None:
    with connect(database_url) as conn:
        if account is None:
            everyone = instructors.listed(conn)
        elif revoke:
            owner, had = instructors.revoke(conn, account)
            print(f"{owner} no longer has the dashboard." if had
                  else f"{owner} wasn't an instructor.")
            return
        else:
            everyone = [instructors.approve(conn, account, name=name, school=school)]
    for person in everyone:
        print(f"{person.name}{f', {person.school}' if person.school else ''} "
              f"({person.account_id}): approved {person.approved_at:%Y-%m-%d}, "
              f"{person.classes} {'class' if person.classes == 1 else 'classes'}.")
    if not everyone:
        print("No instructors yet.")


def _growth(cfg: Config, *, weeks: int, everyone: bool) -> None:
    with connect(cfg.database_url) as conn:
        report = growth.report(conn, own=() if everyone else cfg.own_accounts, weeks=weeks)
    print(growth.text(report))


def _weeks(text: str) -> int:
    if not text.isdigit() or not 1 <= int(text) <= 104:
        raise argparse.ArgumentTypeError(f"expected 1 to 104 weeks, not {text!r}")
    return int(text)


def _oid_range(text: str) -> tuple[int, int]:
    lo, sep, hi = text.partition("-")
    if not sep or not lo.isdigit() or not hi.isdigit():
        raise argparse.ArgumentTypeError(f"expected LO-HI, e.g. 3370000-3390000, not {text!r}")
    return int(lo), int(hi)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="arcosmos-ingest", description="Load astronomical catalogs into Arcosmos storage."
    )
    parser.add_argument("--prod", action="store_true",
                        help="use production's database, from ingest/.env.production "
                             "(`pnpm ingest:prod` passes this)")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("migrate", help="apply pending database migrations from db/migrations")
    commands.add_parser("status", help="list catalog releases and recent ingestion runs")
    sync = commands.add_parser("identity", help="sync canonical objects and identifiers from the "
                                         "active nearby-stars and Exoplanet Archive releases, "
                                         "and SIMBAD and JMDC when loaded. Fast when only the "
                                         "curated files changed since the last one")
    sync.add_argument("--full", action="store_true",
                      help="work out every object again, whatever changed")
    commands.add_parser("sky-index", help="rebuild the cone-search pixels for positions "
                                          "SIMBAD's own HEALPix index misses (identity "
                                          "sync also does this)")
    commands.add_parser("planet-hosts", help="copy Gaia DR4's parallax of each planet host from "
                                             "the builds on R2, for planet searches, where it's "
                                             "missing (identity sync also does this)")
    commands.add_parser("fixture-extract",
                        help="write the fixture database's file (db/fixture/) from the loaded "
                             "database, which it only reads: the rows selection.toml chooses, "
                             "for the API's integration tests in CI")
    commands.add_parser("fixture-load",
                        help=f"empty the database {fixture.URL_VAR} names (its name must end in "
                             f"{fixture.NAME_SUFFIX}) and load the fixture into it: migrations, "
                             "catalogs, identity sync")
    resolve = commands.add_parser("resolve", help="look up a name or designation")
    resolve.add_argument("name", nargs="+", help="e.g. Proxima Centauri b")
    client_key = commands.add_parser(
        "client-key", help="create the API key of a first-party client (one of Arcosmos's own "
                           "apps), revoking its previous key; prints the key once")
    client_key.add_argument("name", help="the client's name, e.g. arcosmos-web")
    plan = commands.add_parser(
        "plan", help="show an account's plan and this month's usage, or move it to another "
                     "plan (paid plans are assigned by hand until billing exists)")
    plan.add_argument("account", help="the account's id, or the email address its owner "
                                      "signed in with")
    plan.add_argument("plan", nargs="?", help="the plan to move it to, e.g. starter or pilot")
    instructor = commands.add_parser(
        "instructor", help="approve an account to use the professors' dashboard and read the "
                           "labs' answer keys, or list who is approved")
    instructor.add_argument("account", nargs="?",
                            help="the account's id, or the email address its owner signed in "
                                 "with. They must have signed in once. Leave it out for a list")
    instructor.add_argument("--name", help="the name students see, e.g. 'Professor Marsh' "
                                           "(default: the account's name)")
    instructor.add_argument("--school", help="where they teach")
    instructor.add_argument("--revoke", action="store_true",
                            help="take the dashboard away, keeping their classes")
    growing = commands.add_parser(
        "growth", help="the weekly report: sign-ups, accounts that have called the API, accounts "
                       "that called it this week, paid accounts, and how people found Arcosmos. "
                       "Reads only, and leaves out the accounts OWN_ACCOUNTS names")
    growing.add_argument("--weeks", type=_weeks, default=8,
                         help="how many weeks to list, this one included (default: 8)")
    growing.add_argument("--everyone", action="store_true",
                         help="count Arcosmos's own accounts too")
    restored = commands.add_parser(
        "restore-check", help="whether a restored copy of the database, at "
                              "RESTORED_DATABASE_URL, is whole. Reads it and this one, "
                              "and changes neither")
    restored.add_argument("--alone", action="store_true",
                          help="read the copy only, for when production can't be read")
    gaia = commands.add_parser(
        "gaia-tiles", help="build the Gaia DR3 subset on R2: every source, 33 columns, as "
                           "HATS Parquet tiles (about 300 GB downloaded, 205 GB written)")
    gaia.add_argument("--build", required=True,
                      help="build name, under catalogs/gaia/dr3/, e.g. v3. Run the same "
                           "build again to resume it; a published build is never changed")
    gaia.add_argument("--reuse", metavar="BUILD",
                      help="copy this earlier build's tiles inside R2 instead of converting "
                           "them again, where they were made from the same source file with "
                           "the same layout and pass the current checks")
    gaia.add_argument("--tile", action="append", metavar="ORDER:NPIX",
                      help="convert only this source partition (repeatable), and publish the "
                           "build as partial, for testing")
    gaia.add_argument("--workers", type=int, default=8,
                      help="tiles converted at once (default: 8)")
    dr4 = commands.add_parser(
        "gaia-dr4-tiles", help="build the Gaia DR4 subset on R2 from ESA's bulk files: core "
                               "tiles of every gaia_source row (44 columns) and an aligned "
                               "companion of astrophysical parameters (GAIA_DR4.md)")
    dr4.add_argument("--build", required=True,
                     help="build name, under catalogs/gaia/dr4/ and catalogs/gaia/dr4-ap/, "
                          "e.g. v1. Run the same build again to resume it; a published build "
                          "is never changed")
    dr4.add_argument("--stage", type=Path,
                     help="local directory for tiles between the two passes (about 440 GB "
                          "for a full build; default: the data directory)")
    dr4.add_argument("--region", action="append", metavar="REGION",
                     help="build only this ESA region, e.g. 233 (repeatable), and publish "
                          "the builds as partial, for testing")
    dr4.add_argument("--workers", type=int, default=6,
                     help="regions processed at once (default: 6)")
    dr4_links = commands.add_parser(
        "gaia-dr4-links", help="build, on R2, the Gaia DR4 source each renumbered Gaia DR3 "
                               "source probably is (from dr3_neighbourhood), for the API to "
                               "resolve DR3 ids to DR4")
    dr4_links.add_argument("--build", required=True,
                           help="build name, under catalogs/gaia/dr4-links/, e.g. v1")
    dr4_links.add_argument("--workers", type=int, default=6,
                           help="regions read at once (default: 6)")
    grelease = commands.add_parser(
        "gaia-release", help="register a published build of a Gaia subset as its catalog's "
                             "active release, so the API can describe and cite it (loads no "
                             "rows: they stay on R2)")
    grelease.add_argument("--build", required=True,
                          help="the build's name, e.g. v2 (DR3) or v1 (DR4: its core and "
                               "companion builds share the name)")
    grelease.add_argument("--release", choices=sorted(gaia_release.RELEASES), default="dr3",
                          help="which Gaia release (default: dr3)")
    grelease.add_argument("--links", metavar="BUILD",
                          help="DR4: the DR3-to-DR4 links build to record, e.g. v1")
    gslice = commands.add_parser(
        "gaia-slice", help="cut a slice of a Gaia subset on R2 to local Parquet: the stars a "
                           "3D map can place (DR3: by a well-measured parallax; DR4: by its "
                           "corrected parallax, else GSP-Phot's distance), for the Gaia "
                           "app's renderer")
    gslice.add_argument("--out", required=True, type=Path,
                        help="directory to write it to (a few GB for DR3 within 1 kpc); run "
                             "the same command again to resume")
    gslice.add_argument("--release", choices=sorted(gaia_slice.RELEASES), default="dr3",
                        help="which Gaia release (default: dr3)")
    gslice.add_argument("--build", help="build of the subset to read (default: the release's "
                                        "current one, v2 for DR3 and v1 for DR4)")
    gslice.add_argument("--max-distance", type=float, metavar="PC",
                        help="keep stars placed up to this many parsecs away (default: no "
                             "limit)")
    gslice.add_argument("--min-parallax-over-error", type=float, default=5.0, metavar="N",
                        help="place a star by its parallax where that is at least N times its "
                             "error (default: 5)")
    gslice.add_argument("--tile", action="append", metavar="ORDER:NPIX",
                        help="slice only this tile (repeatable), for testing")
    gslice.add_argument("--workers", type=int, default=8, help="tiles read at once (default: 8)")
    octree = commands.add_parser(
        "gaia-octree", help="build a level-of-detail octree of a Gaia slice (gaia-slice), as "
                            "static files for the Gaia app")
    octree.add_argument("--slice", required=True, type=Path, help="the slice's directory")
    octree.add_argument("--out", required=True, type=Path,
                        help="a new directory to write the octree to")
    octree.add_argument("--max-distance", type=float, metavar="PC",
                        help="leave out stars the slice places farther than this many parsecs "
                             "(default: none)")
    octree.add_argument("--capacity", type=int, default=gaia_octree.DEFAULT_CAPACITY,
                        help="stars a node holds at most, the deepest excepted (default: "
                             f"{gaia_octree.DEFAULT_CAPACITY:,})")
    oupload = commands.add_parser(
        "gaia-octree-upload", help="upload an octree (gaia-octree) to the public bucket the "
                                   "Gaia app reads in production, as immutable files under a "
                                   "versioned prefix")
    oupload.add_argument("--octree", required=True, type=Path, help="the octree's directory")
    oupload.add_argument("--bucket", default="arcosmos-octree",
                         help="the public R2 bucket (default: arcosmos-octree)")
    oupload.add_argument("--prefix", required=True,
                         help="where under the bucket, ending in a version: gaia/dr4/v1. A new "
                              "build takes a new version, and the app's FIELD_BASE with it")
    oupload.add_argument("--workers", type=int, default=gaia_octree_upload.DEFAULT_WORKERS,
                         help="files sent at once (default: "
                              f"{gaia_octree_upload.DEFAULT_WORKERS})")
    oupload.add_argument("--dry-run", action="store_true",
                         help="check the octree and list what would be sent, sending nothing")
    sim = commands.add_parser(
        "simbad", help="harvest SIMBAD into PostgreSQL: everything the first time, then only "
                       "what changed since the active release")
    sim.add_argument("--full", action="store_true",
                     help="harvest everything again instead of only what changed")
    sim.add_argument("--host", choices=sorted(simbad.HOSTS),
                     help="TAP service to harvest (default: CDS, then the Harvard and IDIA "
                          "mirrors, whichever answers first)")
    sim.add_argument("--sample", action="append", type=_oid_range, metavar="LO-HI",
                     help="development: harvest only this range of SIMBAD oids (repeatable, "
                          "one range per 250,000-oid window); the release is named *.sample")
    sim.add_argument("--refresh", action="store_true",
                     help="discard the downloads of an unfinished harvest instead of resuming")
    sim.add_argument("--allow-shrink", action="store_true",
                     help="publish even if a table lost more than 5%% of its rows")
    for name, (_, help_text) in JOBS.items():
        sub = commands.add_parser(name, help=help_text)
        sub.add_argument("--release", help="release identifier (default: today's UTC date, "
                                           "or the input releases for derived tables)")
        sub.add_argument("--refresh", action="store_true",
                         help="download again even if this release's files are already cached")
        sub.add_argument("--allow-shrink", action="store_true",
                         help="publish even if a table lost more than 5%% of its rows")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-7s %(message)s",
                        datefmt="%H:%M:%S")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
    logging.getLogger("botocore").setLevel(logging.WARNING)

    try:
        if args.command in ("fixture-extract", "fixture-load") and args.prod:
            raise ConfigError("The fixture is for tests: it never reads or writes production.")
        if args.command == "fixture-load":
            # Before load_config: this never knows the loaded database's address.
            fixture.load()
            return 0
        cfg = load_config(production=args.prod)
        if cfg.production:
            work_mem = f", work_mem {cfg.work_mem}" if cfg.work_mem else ""
            print(f"Production database ({cfg.database_host}{work_mem})", file=sys.stderr)
        if args.command == "migrate":
            with connect(cfg.database_url, work_mem=cfg.work_mem) as conn:
                applied = migrate(conn, cfg.migrations_dir)
            print(f"Applied {', '.join(applied)}" if applied else "Database is up to date.")
        elif args.command == "status":
            _status(cfg.database_url)
        elif args.command == "fixture-extract":
            fixture.extract(cfg)
        elif args.command == "identity":
            stats = identity.sync(cfg, full=args.full)
            # A fast sync counts only what it changed: the totals take a scan of every object.
            print(json.dumps(stats.get("totals", stats), indent=2))
            # Apart from the sync, which has succeeded: this may have to read from R2.
            planet_hosts.refresh(cfg)
        elif args.command == "planet-hosts":
            print(json.dumps(planet_hosts.refresh(cfg), indent=2))
        elif args.command == "sky-index":
            with connect(cfg.database_url, work_mem=cfg.work_mem) as conn:
                print(json.dumps(sky_index.refresh(conn), indent=2))
        elif args.command == "resolve":
            _resolve(cfg.database_url, " ".join(args.name))
        elif args.command == "client-key":
            _client_key(cfg.database_url, args.name)
        elif args.command == "plan":
            _plan(cfg.database_url, args.account, args.plan)
        elif args.command == "instructor":
            _instructor(cfg.database_url, args.account, name=args.name, school=args.school,
                        revoke=args.revoke)
        elif args.command == "growth":
            _growth(cfg, weeks=args.weeks, everyone=args.everyone)
        elif args.command == "restore-check":
            report, whole = restore_check.check(cfg, alone=args.alone)
            print(report)
            return 0 if whole else 1
        elif args.command == "gaia-tiles":
            tiles = ([gaia_tiles.Tile(*map(int, t.split(":"))) for t in args.tile]
                     if args.tile else None)
            summary = gaia_tiles.build(cfg, name=args.build, tiles=tiles, workers=args.workers,
                                       reuse=args.reuse)
            print(json.dumps(summary, indent=2))
        elif args.command == "gaia-dr4-tiles":
            summary = gaia_dr4.build(cfg, name=args.build, stage=args.stage,
                                     regions=args.region, workers=args.workers)
            print(json.dumps(summary, indent=2))
        elif args.command == "gaia-dr4-links":
            summary = gaia_dr4.build_links(cfg, name=args.build, workers=args.workers)
            print(json.dumps(summary, indent=2))
        elif args.command == "gaia-release":
            print(json.dumps(gaia_release.register(cfg, build=args.build, release=args.release,
                                                   links=args.links), indent=2))
        elif args.command == "gaia-slice":
            tiles = ([gaia_tiles.Tile(*map(int, t.split(":"))) for t in args.tile]
                     if args.tile else None)
            summary = gaia_slice.run(
                cfg, out=args.out, release=args.release, build=args.build,
                max_distance_pc=args.max_distance,
                min_parallax_over_error=args.min_parallax_over_error, tiles=tiles,
                workers=args.workers)
            print(json.dumps(summary, indent=2))
        elif args.command == "gaia-octree":
            summary = gaia_octree.build(slice_dir=args.slice, out=args.out,
                                        capacity=args.capacity,
                                        max_distance_pc=args.max_distance)
            print(json.dumps(summary, indent=2))
        elif args.command == "gaia-octree-upload":
            summary = gaia_octree_upload.run(cfg, octree=args.octree, bucket=args.bucket,
                                             prefix=args.prefix, workers=args.workers,
                                             dry_run=args.dry_run)
            print(json.dumps(summary, indent=2))
        elif args.command == "simbad":
            job = simbad.Simbad(full=args.full, host=args.host,
                                sample=tuple(sorted(args.sample or ())))
            pipeline.run(cfg, job, refresh=args.refresh, allow_shrink=args.allow_shrink)
        else:
            job, _ = JOBS[args.command]
            pipeline.run(cfg, job, release=args.release, refresh=args.refresh,
                         allow_shrink=args.allow_shrink)
    except (ConfigError, MigrationError, IngestError, RawStoreError, TapError,
            ClientKeyError, PlanError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
