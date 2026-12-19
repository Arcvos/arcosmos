"""Who may use the professors' dashboard, approved by hand (db/migrations/0026).

The dashboard gives the labs' answer keys, and a student can sign in as easily as a professor,
so an account is approved here once someone has checked who it belongs to.
`pnpm ingest instructor <account>` approves one, named as `pnpm ingest plan` names it: by its
id, or by the email address its owner signed in with. They must have signed in once, which is
what makes their account. Run again, it changes the name or school given. `--revoke` takes the
dashboard away and keeps the classes, which come back if the account is approved again.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

import psycopg

from .plans import find_account


@dataclass(frozen=True)
class Instructor:
    account_id: str
    #: The name students see: the one given here, else the account's.
    name: str
    school: str | None
    approved_at: datetime
    classes: int


_QUERY = """
    select i.account_id::text, coalesce(i.shown_name, a.name), i.school, i.approved_at,
        (select count(*) from lab_classes c where c.account_id = i.account_id)
    from instructors i
    join accounts a on a.id = i.account_id
"""


def listed(conn: psycopg.Connection) -> list[Instructor]:
    """Every approved instructor, newest first."""
    return [Instructor(*row)
            for row in conn.execute(_QUERY + " order by i.approved_at desc, i.account_id")]


def approve(conn: psycopg.Connection, ref: str, *, name: str | None = None,
            school: str | None = None) -> Instructor:
    """Approves the account `ref` names. A name or school left out keeps what it had."""
    account = find_account(conn, ref)
    conn.execute(
        """
        insert into instructors (account_id, shown_name, school) values (%s, %s, %s)
        on conflict (account_id) do update set
            shown_name = coalesce(excluded.shown_name, instructors.shown_name),
            school = coalesce(excluded.school, instructors.school)
        """, (account.id, name, school))
    return Instructor(*conn.execute(_QUERY + " where i.account_id = %s",
                                    (account.id,)).fetchone())


def revoke(conn: psycopg.Connection, ref: str) -> tuple[str, bool]:
    """Takes the dashboard from an account. Gives its name, and whether it had it."""
    account = find_account(conn, ref)
    gone = conn.execute("delete from instructors where account_id = %s", (account.id,))
    return account.name, gone.rowcount > 0
