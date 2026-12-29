"""The weekly growth report: whether people sign up, call the API, and come back.

`pnpm ingest:prod growth` reads the database in one read-only transaction and prints totals,
the same by week, and how people say they found Arcosmos (db/migrations/0030). DEFINITIONS,
printed with it, says what each figure counts.

Arcosmos's own accounts are left out where OWN_ACCOUNTS names them (config.py). Nothing printed
says who anyone is, apart from what they typed themselves after choosing "other".

A table a migration hasn't made yet leaves its line saying so, and the rest is still printed.
"""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import psycopg

from .plans import UUID_PATTERN

DEFINITIONS = """\
What these count
  Signed up      Accounts. Each person gets one the first time they sign in, for the API or labs.
  Made a key     Accounts that created a key, revoked ones included. Connected apps don't count.
  Called         Accounts with a request to a data route, by a key or a connected app, revoked
                 ones included, whatever the answer. Using the website doesn't count.
  Paid           Accounts with a live Stripe subscription to a plan, active or past due.
  Weeks run Monday to Sunday in UTC. A deleted account leaves every figure, past weeks included."""

#: The most answers typed after "other" that are printed, newest first.
MAX_DETAILS = 20


@dataclass(frozen=True)
class Week:
    start: date
    signed_up: int
    first_key: int
    first_call: int
    #: Accounts that called in the week, whether or not for the first time.
    called: int


@dataclass(frozen=True)
class Answer:
    #: As the API stores it (FOUND_IN in api/src/survey/schemas.ts), or None for a skip.
    source: str | None
    total: int
    last_7_days: int


@dataclass(frozen=True)
class Report:
    at: datetime
    #: How many accounts were left out as our own.
    left_out: int
    #: How many entries of OWN_ACCOUNTS there were, and the places of those that name no account.
    own_named: int
    own_unknown: tuple[int, ...]
    signed_up: int
    made_key: int
    called: int
    #: Of `called`, those whose every call came through a connected app.
    called_by_app_only: int
    called_last_7_days: int
    #: None before the billing tables exist (0028).
    paid: int | None
    weeks: tuple[Week, ...]
    #: None before the question's table exists (0030).
    answers: tuple[Answer, ...] | None
    details: tuple[tuple[date, str], ...]


def _own_ids(conn: psycopg.Connection, own: Sequence[str]) -> tuple[list[str], tuple[int, ...]]:
    """The ids of the accounts `own` names, and the places (from 1) of entries naming none."""
    ids: list[str] = []
    unknown = []
    for place, ref in enumerate(own, 1):
        if UUID_PATTERN.fullmatch(ref):
            rows = conn.execute("select id::text from accounts where id = %s", (ref,)).fetchall()
        else:
            rows = conn.execute(
                "select a.id::text from accounts a join auth_user u on u.id = a.personal_user_id"
                " where lower(u.email) = lower(%s)", (ref,)).fetchall()
        ids += [i for (i,) in rows]
        if not rows:
            unknown.append(place)
    return sorted(set(ids)), tuple(unknown)


def _exists(conn: psycopg.Connection, table: str) -> bool:
    return conn.execute("select to_regclass(%s) is not null", (table,)).fetchone()[0]


# Each account, and when it first made a key and first called. `api_usage_daily` holds counted
# requests by key and day; a key's rows stay when it is revoked.
_PEOPLE = """
    with people as materialized (
        select a.id, a.created_at, k.first_key, u.first_call, u.last_call, u.by_key
        from accounts a
        left join lateral (
            select min(created_at) as first_key from api_keys
            where account_id = a.id and oauth_client_id is null) k on true
        left join lateral (
            select min(d.first_at) as first_call, max(d.last_at) as last_call,
                bool_or(ak.oauth_client_id is null) as by_key
            from api_keys ak join api_usage_daily d on d.api_key_id = ak.id
            where ak.account_id = a.id) u on true
        where a.id <> all(%(own)s::uuid[])
    )
"""


def read(conn: psycopg.Connection, *, own: Sequence[str] = (), weeks: int = 8) -> Report:
    """The figures. `report` runs this in a read-only transaction."""
    at = conn.execute("select now()").fetchone()[0].astimezone(UTC)
    ids, unknown = _own_ids(conn, own)
    this_week = at.date() - timedelta(days=at.weekday())
    params = {"own": ids, "at": at, "from": this_week - timedelta(weeks=weeks - 1),
              "to": this_week}

    totals = conn.execute(_PEOPLE + """
        select count(*), count(first_key), count(first_call),
            count(*) filter (where not by_key),
            count(*) filter (where last_call > %(at)s - interval '7 days')
        from people""", params).fetchone()

    by_week = conn.execute(_PEOPLE + """
        , weeks as (
            select w::date as day, w at time zone 'UTC' as start,
                (w + interval '7 days') at time zone 'UTC' as stop
            from generate_series(%(from)s::timestamp, %(to)s::timestamp, interval '7 days') w
        )
        select day,
            (select count(*) from people where created_at >= start and created_at < stop),
            (select count(*) from people where first_key >= start and first_key < stop),
            (select count(*) from people where first_call >= start and first_call < stop),
            (select count(distinct k.account_id)
             from api_usage_daily d
             join api_keys k on k.id = d.api_key_id
             join people p on p.id = k.account_id
             where d.day >= weeks.day and d.day < weeks.day + 7)
        from weeks order by day desc""", params).fetchall()

    paid = None
    if _exists(conn, "billing_subscriptions"):
        # As GRANTING in api/src/billing/sync.ts, less trials, which nobody pays for.
        (paid,) = conn.execute("""
            select count(distinct account_id) from billing_subscriptions
            where livemode and plan_id is not null and status in ('active', 'past_due')
                and account_id <> all(%(own)s::uuid[])""", params).fetchone()

    answers = None
    details: list[tuple[date, str]] = []
    if _exists(conn, "account_found_arcosmos"):
        answers = tuple(Answer(*row) for row in conn.execute("""
            select source, count(*),
                count(*) filter (where answered_at > %(at)s - interval '7 days')
            from account_found_arcosmos where account_id <> all(%(own)s::uuid[])
            group by source order by source is null, count(*) desc, source""", params))
        details = conn.execute("""
            select (answered_at at time zone 'UTC')::date, detail from account_found_arcosmos
            where detail is not null and account_id <> all(%(own)s::uuid[])
            order by answered_at desc, account_id limit %(max)s""",
                               params | {"max": MAX_DETAILS}).fetchall()

    return Report(at, len(ids), len(own), unknown, *totals, paid,
                  tuple(Week(*row) for row in by_week), answers, tuple(details))


def report(conn: psycopg.Connection, *, own: Sequence[str] = (), weeks: int = 8) -> Report:
    """The figures, all from one moment. The server refuses any write in this transaction."""
    conn.read_only = True
    conn.isolation_level = psycopg.IsolationLevel.REPEATABLE_READ
    with conn.transaction():
        return read(conn, own=own, weeks=weeks)


def _printable(text: str) -> str:
    """Someone else's words, with nothing in them a terminal would act on."""
    return "".join(c if c.isprintable() else "?" for c in text)


def text(r: Report) -> str:
    """The report as it is printed."""
    out = [f"Arcosmos API growth, {r.at:%Y-%m-%d %H:%M} UTC"]
    if r.own_named:
        out.append(f"Leaving out {r.left_out} of our own accounts (OWN_ACCOUNTS).")
    else:
        out.append("Every account, any of our own included. OWN_ACCOUNTS leaves those out.")
    if r.own_unknown:
        places = ", ".join(map(str, r.own_unknown))
        out.append(f"Warning: OWN_ACCOUNTS entry {places} names no account here.")

    app = f"  ({r.called_by_app_only} only through a connected app)" if r.called_by_app_only else ""
    paid = "not on sale (no billing tables here yet)" if r.paid is None else f"{r.paid:,}"
    out += ["", "Totals",
            f"  Signed up                    {r.signed_up:>6,}",
            f"  Made a key                   {r.made_key:>6,}",
            f"  Called the API               {r.called:>6,}{app}",
            f"  Called in the last 7 days    {r.called_last_7_days:>6,}",
            f"  Paid                         {paid:>6}"]

    out += ["", "By week", "  Week of       Signed up   First key   First call   Called"]
    for n, w in enumerate(r.weeks):
        out.append(f"  {w.start}   {w.signed_up:>9,}   {w.first_key:>9,}   {w.first_call:>10,}"
                   f"   {w.called:>6,}{'   so far' if n == 0 else ''}")

    out += ["", "How they found Arcosmos (asked once, at an account's first key)"]
    if r.answers is None:
        out.append("  Not asked yet: migration 0030 hasn't been applied here.")
    elif not r.answers:
        out.append("  No answers yet.")
    else:
        out.append("                      All time   Last 7 days")
        for a in r.answers:
            name = _printable(a.source).replace("_", " ") if a.source else "(skipped)"
            out.append(f"  {name:<18}  {a.total:>8,}   {a.last_7_days:>11,}")
        if r.details:
            out.append("  Typed after \"other\", newest first:")
            out += [f"    {day}  {_printable(detail)}" for day, detail in r.details]

    return "\n".join([*out, "", DEFINITIONS])
