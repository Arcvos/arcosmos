"""Which Gaia DR4 source a planet host's DR3 source is, as planet_host_dr4 records it."""

from arcosmos_ingest.planet_hosts import BUILDS, COLUMNS, DR4_COLUMNS, match
from arcosmos_ingest.sources.gaia_dr4_candidates import HOST_DR3_COLUMNS


def dr4(source_id, dr3_source_id):
    return {"source_id": source_id, "dr3_source_id": dr3_source_id,
            **{c: f"dr4 {c}" for c in DR4_COLUMNS}}


def rows(ids, same=(), links=None, renumbered=(), dr3=()):
    out = match(set(ids), {r["source_id"]: r for r in same}, links or {},
                {r["source_id"]: r for r in renumbered},
                {i: {c: f"dr3 {c}" for c in HOST_DR3_COLUMNS} for i in dr3})
    return [dict(zip(COLUMNS, row, strict=True)) for row in out]


def test_the_same_number_where_dr4_says_so():
    (row,) = rows([1], same=[dr4(1, 1)])
    assert (row["dr4_source_id"], row["found_by"]) == (1, "dr3_neighbourhood")
    assert row["parallax"] == "dr4 parallax" and row["dr3_ra"] is None
    assert row["builds"] == BUILDS


def test_a_renumbered_source_is_never_the_one_now_using_its_number():
    (row,) = rows([1], same=[dr4(1, 7)], links={1: 2}, renumbered=[dr4(2, 1)])
    assert (row["dr4_source_id"], row["found_by"]) == (2, "dr3_neighbourhood")
    # Nor when that one has no counterpart, and the link's own doesn't confirm it.
    (row,) = rows([1], same=[dr4(1, None)], links={1: 2}, renumbered=[dr4(2, 9)], dr3=[1])
    assert row["dr4_source_id"] is None


def test_the_same_number_unlinked_keeps_dr3s_position_for_the_api():
    (row,) = rows([1], same=[dr4(1, None)], dr3=[1])
    assert (row["dr4_source_id"], row["found_by"]) == (1, "same_source_id")
    assert row["dr3_ra"] == "dr3 ra"


def test_a_source_without_one_has_an_empty_row():
    first, second = rows([1, 2], same=[dr4(2, 5)])
    for row in (first, second):
        assert row["dr4_source_id"] is None and row["found_by"] is None
        assert row["parallax"] is None
