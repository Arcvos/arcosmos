"""Accounts' plans, assigned by hand until billing exists (db/migrations/0013).

`pnpm ingest plan <account> [<plan>]` shows an account's plan and this month's usage, or
moves the account to another plan. The account is named by its id, or by the email address
of the person whose personal account it is. A move applies to the account's next request:
the API reads the plan with the key on every request.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

import psycopg

UUID_PATTERN = re.compile(r"[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}")


class PlanError(RuntimeError):
    pass


@dataclass(frozen=True)
class AccountPlan:
    id: str
    name: str
    plan: str
    plan_name: str
    monthly_requests: int
    max_active_keys: int
    #: Requests counted this calendar month (UTC), as the API counts them.
    used: int


_ACCOUNT_QUERY = """
    select a.id::text, a.name, p.id, p.name, p.monthly_requests, p.max_active_keys,
        coalesce((select u.requests from account_usage u
                  where u.account_id = a.id
                    and u.period = date_trunc('month', now() at time zone 'utc')::date), 0)
    from accounts a
    join plans p on p.id = a.plan_id
    left join auth_user u on u.id = a.personal_user_id
    where {where}
"""


def find_account(conn: psycopg.Connection, ref: str) -> AccountPlan:
    """The account `ref` names: its id, or the email address of its personal account's owner."""
    if UUID_PATTERN.fullmatch(ref):
        rows = conn.execute(_ACCOUNT_QUERY.format(where="a.id = %s"), (ref,)).fetchall()
    else:
        rows = conn.execute(_ACCOUNT_QUERY.format(where="lower(u.email) = lower(%s)"),
                            (ref,)).fetchall()
    if not rows:
        raise PlanError(f"No account is named {ref!r}: give its id, or the email address "
                        "its owner signed in with.")
    return AccountPlan(*rows[0])


def plan_ids(conn: psycopg.Connection) -> list[str]:
    return [plan for (plan,) in conn.execute("select id from plans order by monthly_requests, id")]


def set_plan(conn: psycopg.Connection, ref: str, plan: str) -> tuple[AccountPlan, AccountPlan]:
    """Moves the account to `plan`. Returns the account before and after."""
    known = plan_ids(conn)
    if plan not in known:
        raise PlanError(f"There is no plan {plan!r}. Plans: {', '.join(known)}.")
    before = find_account(conn, ref)
    conn.execute("update accounts set plan_id = %s where id = %s", (plan, before.id))
    return before, find_account(conn, before.id)
