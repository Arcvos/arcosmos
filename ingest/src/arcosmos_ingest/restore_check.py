"""Whether a restored copy of the database is whole: `pnpm ingest:prod restore-check`.

PlanetScale restores a backup to a branch of its own (AGENTS.md, Restoring the database). This
reads that branch, at RESTORED_DATABASE_URL, and production, and compares them: tables, indexes,
extensions, migrations, active releases, the API role's grants, and how many rows each table of
ours holds. Both are only read, each in one read-only transaction.

With `--alone` production isn't read, for when it can't be: the copy is then held to this
checkout's migrations.

A table is compared by its rows unless CATALOG_TABLES names it, so one added later is too.
Nothing printed says who anyone is.
"""
from __future__ import annotations

from collections.abc import Collection
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict

from .config import Config, ConfigError
from .db import connect

#: Tables of `public` that ingestion fills, so they could be loaded again. Too large to count:
#: PostgreSQL's own estimates are compared.
CATALOG_TABLES = frozenset({
    "astronomical_objects", "catalog_columns", "catalog_release_files", "catalog_releases",
    "catalogs", "ingestion_runs", "name_lookup", "object_catalog_records", "object_identifiers",
    "object_relations", "planet_host_dr4", "schema_migrations", "sky_fast_movers",
    "sky_index_fallback"})

#: Tables whose rows people delete, or have deleted. A row the copy has and production doesn't
#: was deleted since the backup, and is back.
DELETABLE = ("auth_user", "accounts", "lab_classes", "lab_assignments", "lab_sittings")

#: The group the API's role writes through (db/migrations/0012), and the role it reads through.
API_ROLES = ("arcosmos_api_writer", "pg_read_all_data")

#: A search for a name, as the API makes it: it needs the functions, their indexes and the rows.
SAMPLE = "Sirius"


@dataclass(frozen=True)
class Inventory:
    #: Every table, view, index and function of ours, as "kind schema.name".
    objects: frozenset[str]
    broken_indexes: frozenset[str]
    extensions: frozenset[str]
    migrations: dict[str, str]
    #: Each catalog's active release.
    releases: frozenset[str]
    #: "arcosmos_api_writer: INSERT on public.accounts", and who belongs to API_ROLES.
    grants: frozenset[str]
    members: frozenset[str]
    #: Rows by table: counted for our own, estimated for catalogs (None where never analyzed).
    rows: dict[str, int]
    estimates: dict[str, int | None]
    #: The ids in each of DELETABLE, the keys revoked, and the students with a name.
    ids: dict[str, frozenset[str]]
    revoked_keys: frozenset[str]
    named_students: frozenset[str]
    last_request: datetime | None
    finds_sample: bool


def _set(conn: psycopg.Connection, query: str, params: tuple = ()) -> frozenset[str]:
    return frozenset(value for (value,) in conn.execute(query, params))


_OURS = "n.nspname not like 'pg\\_%%' and n.nspname <> 'information_schema'"
# What an extension made is the extension's, which is compared by name.
_NOT_EXTENSIONS = """not exists (select from pg_depend d
    where d.classid = %s::regclass and d.objid = {oid} and d.deptype = 'e')"""


def read(conn: psycopg.Connection) -> Inventory:
    """What `conn`'s database holds. Run in a read-only transaction by `check`."""
    objects = _set(conn, f"""
        select case c.relkind when 'i' then 'index ' when 'v' then 'view '
                    when 'm' then 'view ' when 'S' then 'sequence ' else 'table ' end
               || n.nspname || '.' || c.relname
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where {_OURS} and c.relkind in ('r', 'p', 'v', 'm', 'i', 'S')
          and {_NOT_EXTENSIONS.format(oid="c.oid")}""", ("pg_class",))
    functions = _set(conn, f"""
        select 'function ' || p.oid::regprocedure::text
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where {_OURS} and {_NOT_EXTENSIONS.format(oid="p.oid")}""", ("pg_proc",))
    tables = sorted(o.removeprefix("table public.") for o in objects
                    if o.startswith("table public."))
    rows = {t: conn.execute(sql.SQL("select count(*) from public.{}").format(sql.Identifier(t)))
            .fetchone()[0] for t in tables if t not in CATALOG_TABLES}
    estimates = {name: None if estimate < 0 else int(estimate) for name, estimate in conn.execute(
        f"""select n.nspname || '.' || c.relname, c.reltuples
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where {_OURS} and c.relkind = 'r'
              and (n.nspname <> 'public' or c.relname = any(%s))""",
        (sorted(CATALOG_TABLES),))}
    return Inventory(
        objects=objects | functions,
        broken_indexes=_set(conn, "select indexrelid::regclass::text from pg_index"
                                  " where not (indisvalid and indisready)"),
        extensions=_set(conn, "select extname::text from pg_extension"),
        migrations=dict(conn.execute("select version, sha256 from schema_migrations").fetchall()),
        releases=_set(conn, "select catalog_id::text || ' ' || release_identifier"
                            " from catalog_releases where status = 'active'"),
        grants=_set(conn, f"""
            select pg_get_userbyid(a.grantee) || ': ' || a.privilege_type || ' on '
                   || n.nspname || '.' || c.relname
            from pg_class c join pg_namespace n on n.oid = c.relnamespace,
                 aclexplode(c.relacl) a
            where {_OURS} and pg_get_userbyid(a.grantee) = any(%s)""", (list(API_ROLES),)),
        members=_set(conn, "select pg_get_userbyid(member) || ' in ' || pg_get_userbyid(roleid)"
                           " from pg_auth_members where pg_get_userbyid(roleid) = any(%s)",
                     (list(API_ROLES),)),
        rows=rows,
        estimates=estimates,
        ids={t: _set(conn, f"select id::text from {t}") for t in DELETABLE},
        revoked_keys=_set(conn, "select id::text from api_keys where revoked_at is not null"),
        named_students=_set(conn, "select id::text from lab_sittings where last_name is not null"),
        last_request=conn.execute("select max(last_at) from api_usage_daily").fetchone()[0],
        finds_sample=conn.execute("select exists (select from resolve_identifier(%s))",
                                  (SAMPLE,)).fetchone()[0],
    )


@dataclass(frozen=True)
class Result:
    #: What is wrong with the copy. Empty when it's whole.
    problems: tuple[str, ...]
    #: What was undone by going back in time: to do again if the copy goes live.
    undone: tuple[str, ...]


def _some(names: Collection[str], limit: int = 8) -> str:
    shown = ", ".join(sorted(names)[:limit])
    return f"{shown} and {len(names) - limit} more" if len(names) > limit else shown


def compare(copy: Inventory, live: Inventory | None, migrations: Collection[str]) -> Result:
    """The copy against production, or against this checkout's `migrations` where there's none."""
    problems, undone = [], []

    def lacks(what: str, wanted: Collection[str], has: Collection[str]) -> None:
        if missing := set(wanted) - set(has):
            problems.append(f"{what}: {_some(missing)}")

    lacks("Migrations it lacks (run `migrate` on it)",
          live.migrations if live else migrations, copy.migrations)
    if copy.broken_indexes:
        problems.append(f"Indexes that are broken: {_some(copy.broken_indexes)}")
    if not copy.finds_sample:
        problems.append(f"It finds no object named {SAMPLE}")
    if not copy.releases:
        problems.append("No catalog has an active release")
    for role in API_ROLES:
        if not any(m.endswith(f" in {role}") for m in copy.members):
            problems.append(f"No role belongs to {role}, so the API couldn't use it")
    if live is None:
        if "pg_trgm" not in copy.extensions:
            problems.append("The extension pg_trgm isn't installed")
        return Result(tuple(problems), ())

    lacks("Tables, views, indexes or functions missing", live.objects, copy.objects)
    lacks("Extensions missing", live.extensions, copy.extensions)
    lacks("Active releases missing", live.releases, copy.releases)
    lacks("Grants missing", live.grants, copy.grants)
    lacks("Role memberships missing", live.members, copy.members)
    lacks("Tables empty that have rows in production",
          [t for t, n in live.rows.items() if n], [t for t, n in copy.rows.items() if n])
    far = [t for t, n in live.estimates.items()
           if n and copy.estimates.get(t) is not None and abs(copy.estimates[t] - n) > n * 0.05]
    if far:
        problems.append(f"Catalog tables whose size differs by over 5%: {_some(far)}")

    for table in DELETABLE:
        if back := copy.ids[table] - live.ids[table]:
            undone.append(f"{len(back):,} deleted from {table} since the backup")
    if back := live.revoked_keys - copy.revoked_keys:
        undone.append(f"{len(back):,} API keys or connected apps revoked since the backup")
    if back := (copy.named_students - live.named_students) & live.ids["lab_sittings"]:
        undone.append(f"{len(back):,} students' names removed since the backup")
    return Result(tuple(problems), tuple(undone))


def text(copy: Inventory, live: Inventory | None, result: Result) -> str:
    """The report `restore-check` prints."""
    lines = []
    width = max(map(len, copy.rows), default=0)
    if live:
        lines += [f"{'':{width}}  {'production':>12}  {'restored':>12}"]
        for table in sorted(live.rows | copy.rows):
            a, b = live.rows.get(table), copy.rows.get(table)
            shown = [f"{'none' if n is None else format(n, ','):>12}" for n in (a, b)]
            lines.append(f"{table:{width}}  {shown[0]}  {shown[1]}{'' if a == b else '  differs'}")
        lines += ["", "Rows differ by what changed since the backup."]
    else:
        lines += [f"{table:{width}}  {n:>12,}" for table, n in sorted(copy.rows.items())]
    lines.append("")
    for name, of in (("production", live), ("restored", copy)):
        if of:
            at = of.last_request and of.last_request.astimezone(UTC)
            lines.append(f"Latest counted request, {name}: "
                         + (f"{at:%Y-%m-%d %H:%M:%S %Z}" if at else "none"))
    if result.undone:
        lines += ["", "Going live, the copy would undo:", *(f"  - {u}" for u in result.undone)]
    lines.append("")
    if result.problems:
        lines += ["The restored copy has PROBLEMS:", *(f"  - {p}" for p in result.problems)]
    else:
        lines.append("The restored copy is whole.")
    return "\n".join(lines)


def snapshot(conn: psycopg.Connection) -> Inventory:
    """`read`, in one read-only transaction that sees one moment."""
    with conn.transaction():
        conn.execute("set transaction isolation level repeatable read, read only")
        return read(conn)


def _same(a: str, b: str) -> bool:
    """Whether two addresses are one database, whatever their passwords and options."""
    def place(url: str) -> tuple:
        parts = conninfo_to_dict(url)
        return tuple(parts.get(k) for k in ("host", "user", "dbname"))
    return place(a) == place(b)


def check(cfg: Config, *, alone: bool = False) -> tuple[str, bool]:
    """The report on the copy at RESTORED_DATABASE_URL, and whether it is whole."""
    if not cfg.restored_database_url:
        where = "ingest/.env.production" if cfg.production else "ingest/.env"
        raise ConfigError(f"RESTORED_DATABASE_URL is not set in {where}: the restored branch's "
                          "address, as DATABASE_URL is written.")
    if _same(cfg.restored_database_url, cfg.database_url):
        raise ConfigError("RESTORED_DATABASE_URL and DATABASE_URL are the same database.")
    with connect(cfg.restored_database_url) as conn:
        copy = snapshot(conn)
    live = None
    if not alone:
        with connect(cfg.database_url) as conn:
            live = snapshot(conn)
    migrations = {path.stem for path in Path(cfg.migrations_dir).glob("*.sql")}
    result = compare(copy, live, migrations)
    return text(copy, live, result), not result.problems
