import numpy as np
import pyarrow as pa
import pytest

from arcosmos_ingest import gaia_slice as gs


def _dr4_tile(rows: list[dict]) -> pa.Table:
    """A DR4 tile's core and companion columns, as the slice reads them side by side."""
    defaults = {
        "dr3_source_id": None, "ra": 10.0, "dec": 20.0, "parallax": None,
        "parallax_error": None, "tentative_parallax_bias": None, "pmra": 0.0, "pmdec": 0.0,
        "phot_g_mean_mag": 15.0, "phot_bp_mean_mag": 15.5, "phot_rp_mean_mag": 14.5,
        "ruwe": 1.0, "unreliable_astrometry": False, "unreliable_g_photometry": False,
        "distance_gspphot": None, "distance_gspphot_lower": None,
        "distance_gspphot_upper": None, "ag_gspphot": None, "ebpminrp_gspphot": None,
        "classprob_dsc_combmod_quasar": None, "classprob_dsc_combmod_galaxy": None,
    }
    types = {"dr3_source_id": pa.int64(), "unreliable_astrometry": pa.bool_(),
             "unreliable_g_photometry": pa.bool_(), "ra": pa.float64(), "dec": pa.float64(),
             "parallax": pa.float64(), "pmra": pa.float64(), "pmdec": pa.float64()}
    full = [defaults | {"source_id": i + 1} | r for i, r in enumerate(rows)]
    names = ["source_id", *gs.DR4_COLUMNS[1:], *gs.DR4_COMPANION_COLUMNS]
    return pa.table({n: pa.array([r[n] for r in full], types.get(n, pa.float32()
                                                                  if n != "source_id"
                                                                  else pa.int64()))
                     for n in names})


def _placed(table: pa.Table, **cut) -> dict[int, dict]:
    kept, stats = gs._slice_dr4_tile(table, gs._cut("dr4", cut.get("max_distance_pc"),
                                                    cut.get("min_poe", 5.0)))
    return {r["source_id"]: r for r in kept.to_pylist()}, stats


def test_dr4_places_by_corrected_parallax_else_model_distance():
    model = {"distance_gspphot": 3000.0, "distance_gspphot_lower": 2700.0,
             "distance_gspphot_upper": 3300.0}
    table = _dr4_tile([
        # 1: a good parallax once corrected (2.02 / 0.1 = 20 sigma), at 1000 / 2.02 pc.
        {"parallax": 2.0, "parallax_error": 0.1, "tentative_parallax_bias": -0.02, **model},
        # 2: 4.9 sigma once corrected (0.49 / 0.1), though 5.1 as published: the model's.
        {"parallax": 0.51, "parallax_error": 0.1, "tentative_parallax_bias": 0.02, **model},
        # 3: a good parallax ESA flags as unreliable: the model's.
        {"parallax": 2.0, "parallax_error": 0.1, "tentative_parallax_bias": 0.0,
         "unreliable_astrometry": True, **model},
        # 4: a parallax with no zero-point, and no model distance: not placed.
        {"parallax": 2.0, "parallax_error": 0.1},
        # 5: a weak parallax, and a quasar to DSC-Combmod: not placed by a stellar model.
        {"parallax": 0.1, "parallax_error": 0.1, "tentative_parallax_bias": 0.0, **model,
         "classprob_dsc_combmod_quasar": 0.9},
        # 6: no parallax at all, a model distance: placed by it.
        {**model, "dr3_source_id": 42},
    ])
    placed, stats = _placed(table)
    assert sorted(placed) == [1, 2, 3, 6]
    one = placed[1]
    assert not one["model_distance"]
    assert one["distance"] == pytest.approx(1000 / 2.02, rel=1e-6)
    assert one["distance_lower"] == pytest.approx(1000 / 2.12, rel=1e-6)
    assert one["distance_upper"] == pytest.approx(1000 / 1.92, rel=1e-6)
    for i in (2, 3, 6):
        assert placed[i]["model_distance"]
        assert (placed[i]["distance"], placed[i]["distance_lower"],
                placed[i]["distance_upper"]) == (3000.0, 2700.0, 3300.0)
    assert placed[6]["dr3_source_id"] == 42
    assert stats["rows"] == 6
    assert stats["without_parallax"] == 1
    assert stats["without_zero_point"] == 1
    assert stats["with_model_distance"] == 5
    assert stats["model_distance_extragalactic"] == 1
    assert (stats["kept"], stats["kept_by_parallax"], stats["kept_by_model_distance"]) == (4, 1, 3)
    assert stats["kept_unreliable_astrometry"] == 1
    assert stats["kept_by_distance"]["parallax"][2] == 1      # 495 pc: 200-500 pc
    assert stats["kept_by_distance"]["model_distance"][5] == 3  # 2-5 kpc


def test_dr4_distance_limit_applies_to_the_placing_distance():
    table = _dr4_tile([
        # A 20-sigma parallax at 2 kpc, beyond a 1 kpc limit: not then placed by its model.
        {"parallax": 0.5, "parallax_error": 0.025, "tentative_parallax_bias": 0.0,
         "distance_gspphot": 900.0},
        {"distance_gspphot": 900.0},
        {"distance_gspphot": 1100.0},
    ])
    placed, _ = _placed(table, max_distance_pc=1000.0)
    assert sorted(placed) == [2]
    # No upper bound where a cut below one sigma lets a parallax within its error through.
    weak = _dr4_tile([{"parallax": 0.05, "parallax_error": 0.1,
                       "tentative_parallax_bias": 0.0}])
    placed, _ = _placed(weak, min_poe=0.4)
    assert placed[1]["distance_upper"] is None


def test_summing_stats():
    results = [{"kept": 1, "counts": [[1, 2]], "by": {"a": [1, 0]}},
               {"kept": 2, "counts": [[3, 4]], "by": {"a": [0, 5]}}]
    assert gs._add(results, "kept") == 3
    assert gs._add(results, "counts") == [[4, 6]]
    assert gs._add(results, "by") == {"a": [1, 5]}


def test_cut_without_a_distance():
    assert gs._cut("dr3", None, 5.0)["min_parallax_mas"] is None
    assert gs._cut("dr4", 1000.0, 5.0) == {
        "max_distance_pc": 1000.0, "min_parallax_mas": 1.0, "min_parallax_over_error": 5.0,
        "parallax_zero_point": "tentative_parallax_bias", "model_distance": "distance_gspphot"}
