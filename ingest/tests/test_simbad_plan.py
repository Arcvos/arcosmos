"""Planning a SIMBAD harvest: windows of oids and the fetches that cover them."""

import json
from itertools import pairwise

import pytest

from arcosmos_ingest.releases import IngestError
from arcosmos_ingest.sources.simbad import (
    HOSTS,
    SPECS,
    WINDOW,
    FetchJob,
    Simbad,
    Window,
    _added_tables,
    _unfinished_hosts,
    all_rows,
    changed_rows,
    grid_windows,
    plan_fetches,
    read_counts,
    sample_windows,
)


def test_grid_covers_every_oid_up_to_the_highest():
    windows = grid_windows(3 * WINDOW + 5)
    assert [w.index for w in windows] == [0, 1, 2, 3]
    assert windows[0] == Window(0, 0, WINDOW - 1)
    assert windows[-1] == Window(3, 3 * WINDOW, 4 * WINDOW - 1)


def test_sample_ranges_are_cut_at_window_boundaries():
    windows = sample_windows([(WINDOW - 10, WINDOW + 9), (5 * WINDOW, 5 * WINDOW + 99)])
    assert windows == [Window(0, WINDOW - 10, WINDOW - 1), Window(1, WINDOW, WINDOW + 9),
                       Window(5, 5 * WINDOW, 5 * WINDOW + 99)]


def test_sample_ranges_cant_share_a_window():
    with pytest.raises(IngestError, match="different"):
        sample_windows([(10, 20), (30, 40)])


def test_sample_range_must_be_ordered():
    with pytest.raises(IngestError):
        sample_windows([(40, 30)])


def test_adjacent_small_windows_are_packed_up_to_the_row_limit():
    windows = grid_windows(5 * WINDOW)
    counts = {0: 400, 1: 400, 2: 400, 3: 400, 4: 400, 5: 400}
    jobs = plan_fetches(windows, counts, max_rows=1000)
    assert jobs == [FetchJob((0, 1), ((0, 2 * WINDOW - 1),)),
                    FetchJob((2, 3), ((2 * WINDOW, 4 * WINDOW - 1),)),
                    FetchJob((4, 5), ((4 * WINDOW, 6 * WINDOW - 1),))]


def test_empty_windows_are_skipped_or_absorbed_but_never_trail():
    windows = grid_windows(5 * WINDOW)
    counts = {1: 10, 3: 10}
    jobs = plan_fetches(windows, counts, max_rows=1000)
    # Window 2 (empty) sits between two non-empty windows; 0, 4 and 5 add nothing.
    assert jobs == [FetchJob((1, 2, 3), ((WINDOW, 4 * WINDOW - 1),))]


def test_large_window_is_split_into_even_ranges():
    windows = grid_windows(WINDOW - 1)
    jobs = plan_fetches(windows, {0: 2500}, max_rows=1000)
    assert len(jobs) == 1
    job = jobs[0]
    assert job.windows == (0,)
    assert len(job.ranges) == 3
    assert job.ranges[0][0] == 0 and job.ranges[-1][1] == WINDOW - 1
    # The ranges tile the window without gaps or overlaps.
    for (_, hi), (lo, _) in pairwise(job.ranges):
        assert lo == hi + 1


def test_sample_windows_that_arent_adjacent_are_fetched_separately():
    windows = sample_windows([(10, 20), (WINDOW * 3, WINDOW * 3 + 5)])
    jobs = plan_fetches(windows, {0: 5, 3: 5}, max_rows=1000)
    assert jobs == [FetchJob((0,), ((10, 20),)), FetchJob((3,), ((WINDOW * 3, WINDOW * 3 + 5),))]


def test_unfinished_harvest_host_is_tried_first():
    harvard = HOSTS["harvard"]
    assert Simbad().host_order([harvard]) == [harvard, HOSTS["cds"], HOSTS["idia"]]
    assert Simbad().host_order([]) == list(HOSTS.values())
    # An explicit --host wins, even over an unfinished harvest elsewhere.
    assert Simbad(host="idia").host_order([harvard]) == [HOSTS["idia"]]


def test_unfinished_hosts_come_from_download_markers(tmp_path):
    attempt = tmp_path / "2026-10-14"
    attempt.mkdir()
    (attempt / "harvest.json").write_text(json.dumps({"host": HOSTS["harvard"]}),
                                          encoding="utf-8")
    assert _unfinished_hosts(tmp_path) == [HOSTS["harvard"]]
    assert _unfinished_hosts(tmp_path / "missing") == []


def test_read_counts_parses_float_window_numbers(tmp_path):
    path = tmp_path / "counts.csv"
    path.write_text("w,n\n0.0,3123531\n13.0,42\n", encoding="utf-8")
    assert read_counts(path) == {0: 3123531, 13: 42}


def test_magnitudes_are_harvested_only_in_their_bands():
    flux = SPECS["flux"]
    bands = "t.filter IN ('U', 'B', 'V', 'R', 'I', 'J', 'H', 'K')"
    assert all_rows(flux).where == (bands,)
    # A delta's changed rows keep the bands too, for both the object and its parent.
    assert all(bands in s.where for s in changed_rows(flux, "2026-11-01"))
    assert all_rows(SPECS["basic"]).where == ()


def test_a_table_added_since_the_base_release_is_fetched_whole():
    held = {"basic": {}, "ident": {}, "otypes": {}, "h_link": {}, "merges": {}}
    assert [s.name for s in _added_tables({"metadata": {"tables": held}})] == ["flux"]
    assert _added_tables({"metadata": {"tables": {**held, "flux": {}}}}) == []
