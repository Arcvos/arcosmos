"""Recording what a run publishes (releases.py), which retires the API's cached answers."""

from contextlib import contextmanager

import pytest

from arcosmos_ingest import releases


class FakeConnection:
    """Notes each statement and the edges of each transaction, in order."""

    def __init__(self):
        self.log = []

    def execute(self, query, params=None):
        self.log.append((" ".join(str(query).split()), params))

    @contextmanager
    def transaction(self):
        self.log.append("begin")
        try:
            yield
        except BaseException:
            self.log.append("rollback")
            raise
        self.log.append("commit")


def test_publishing_notes_the_change_in_its_own_transaction():
    # A process killed right after the commit has then already said the data changed.
    conn = FakeConnection()
    with releases.publishing(conn, 7):
        conn.execute("flip the views")
    note = ("update ingestion_runs set finished_at = clock_timestamp() where id = %s", (7,))
    assert conn.log == ["begin", ("flip the views", None), note, "commit"]


def test_publishing_notes_nothing_that_failed():
    conn = FakeConnection()
    with pytest.raises(RuntimeError), releases.publishing(conn, 7):
        raise RuntimeError("no such table")
    assert conn.log == ["begin", "rollback"]
