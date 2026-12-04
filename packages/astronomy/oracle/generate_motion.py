"""Write test fixtures for the astronomy package's space motion, computed by Astropy.

Run from the repo root:

    uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate_motion.py

Two sections: `SkyCoord.apply_space_motion` (with the `erfa.pmsafe` call Astropy made, caught
as it was made), and coordinates with proper motions, distances and radial velocities
transformed between frames. Random stars are drawn from seeded generators (Python's
`random.Random`, only `.random()`), so the fixture is the same on every run. Every number is
written as Python's repr gives it: nothing is rounded.

The run is offline, as generate_time.py's is: no IERS table is opened (the epochs go to TDB,
which needs no UT1), downloads and internet access are switched off before Astropy reads
anything, and the leap-second table is the one built into ERFA.
"""

from __future__ import annotations

import datetime
import json
import math
import platform
import random
import warnings
from pathlib import Path

import astropy
import astropy.units as u
import erfa
import numpy as np
from astropy.utils import iers
from astropy.utils.data import conf as data_conf

# Offline before anything reads a table.
iers.conf.auto_download = False
data_conf.allow_internet = False

from astropy.coordinates import (  # noqa: E402
    FK5,
    ICRS,
    BarycentricMeanEcliptic,
    Galactic,
    RadialDifferential,
    SkyCoord,
    Supergalactic,
    UnitSphericalCosLatDifferential,
    UnitSphericalDifferential,
    UnitSphericalRepresentation,
)
from astropy.time import Time, TimeDelta  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "test" / "fixtures" / "astropy-motion.json"
COMMAND = (
    "uv run --project packages/astronomy/oracle python "
    "packages/astronomy/oracle/generate_motion.py"
)
SEED = 20261204

MAS_YR = u.mas / u.yr
KM_S = u.km / u.s
DT_UNITS = {"s": u.s, "yr": u.yr}

# Each frame's names for longitude, latitude and the two proper motions, as Astropy's.
FRAMES = {
    "icrs": ("ra", "dec", "pm_ra_cosdec", "pm_dec"),
    "fk5": ("ra", "dec", "pm_ra_cosdec", "pm_dec"),
    "galactic": ("l", "b", "pm_l_cosb", "pm_b"),
    "supergalactic": ("sgl", "sgb", "pm_sgl_cossgb", "pm_sgb"),
    "barycentricmeanecliptic": ("lon", "lat", "pm_lon_coslat", "pm_lat"),
}
TRANSFORM_TARGETS = [
    ("galactic", None),
    ("supergalactic", None),
    ("fk5", "J2000"),
    ("fk5", "B1950"),
    ("barycentricmeanecliptic", "J2000"),
    ("barycentricmeanecliptic", "J2050"),
]
EQUINOXES = ["B1950", "J2000", "J2050"]

# Real stars, as our SIMBAD harvest holds them (simbad.basic, 2026): ICRS position at epoch
# J2000, proper motion (mas/yr, RA with cos(dec)), parallax (mas) and radial velocity (km/s).
# Positions, proper motions and parallaxes are Gaia DR3 (2020yCat.1350....0G) except Vega's,
# Sirius's and Polaris's, which are Hipparcos 2007 (2007A&A...474..653V).
STARS = {
    "Barnard's star": (269.4520769586187, 4.693364966576667, -801.551, 10362.394,
                       546.9759, -110.11),
    "Proxima Centauri": (217.42894222160578, -62.67949018907555, -3781.741, 769.465,
                         768.0665, -20.578199),
    "61 Cygni A": (316.7247482895925, 38.74941731943694, 4164.209, 3249.614,
                   285.9949, -65.82),
    "Kapteyn's star": (77.91912433145708, -45.01843381524333, 6491.223, -5708.614,
                       254.1986, 245.234),
    "Groombridge 1830": (178.2448639115646, 37.718681698090286, 4002.655, -5817.8,
                         109.0296, -98.008),
    "Vega": (279.234734787025, 38.783688956244, 200.94, 286.23, 130.23, -13.5),
    "Sirius": (101.28715533333335, -16.71611586111111, -546.01, -1223.07, 379.21, -5.5),
    "HE 0437-5439": (69.55326173676, -54.55328749576, 0.853, 1.614, 0.0409, 723.0),
    "HD 140283": (235.76290466259124, -10.933498803663333, -1115.141, -303.573,
                  16.2672, -170.101),
    "Polaris": (37.954560670189856, 89.26410896994187, 44.48, -11.85, 7.54, -16.42),
    "sigma Octantis": (317.19526487582993, -88.95649953627, 26.323, 4.721, 11.1005, 11.9),
    "85 Pegasi": (0.5431196641087498, 27.081833083809446, 716.46, -941.497, 81.179, -36.22),
}

J2000 = {"format": "jyear_str", "value": "J2000", "scale": "tt"}


def pick(rng: random.Random, seq: list):
    """A seeded choice that uses only `.random()`, whose stream Python keeps stable."""
    return seq[int(rng.random() * len(seq))]


def star(lon, lat, pm_lon=None, pm_lat=None, distance=None, rv=None) -> dict:
    return {"lon": lon, "lat": lat, "pm_lon": pm_lon, "pm_lat": pm_lat,
            "distance": distance, "rv": rv}


def real(name: str, distance=True, rv=True) -> dict:
    ra, dec, pmra, pmdec, plx, v = STARS[name]
    return star(ra, dec, pmra, pmdec, 1000.0 / plx if distance else None, v if rv else None)


def tin(fmt: str, value, scale: str) -> dict:
    return {"format": fmt, "value": value, "scale": scale}


def dtin(value: float, unit: str) -> dict:
    return {"value": value, "unit": unit}


# ---------------------------------------------------------------------------------------------
# Building and reading coordinates and times


def frame_obj(name: str, equinox: str | None):
    if name == "icrs":
        return ICRS()
    if name == "fk5":
        return FK5(equinox=Time(equinox))
    if name == "galactic":
        return Galactic()
    if name == "supergalactic":
        return Supergalactic()
    if name == "barycentricmeanecliptic":
        return BarycentricMeanEcliptic(equinox=Time(equinox))
    raise ValueError(name)


def frame_key(name: str, equinox: str | None) -> str:
    return f"{name}@{equinox}" if equinox else name


def make_coord(frame: str, equinox: str | None, s: dict, obstime: Time | None) -> SkyCoord:
    lon, lat, pml, pmb = FRAMES[frame]
    kw: dict = {lon: s["lon"] * u.deg, lat: s["lat"] * u.deg}
    if s["pm_lon"] is not None:
        kw[pml] = s["pm_lon"] * MAS_YR
        kw[pmb] = s["pm_lat"] * MAS_YR
    if s["distance"] is not None:
        kw["distance"] = s["distance"] * u.pc
    if s["rv"] is not None:
        kw["radial_velocity"] = s["rv"] * KM_S
    if obstime is not None:
        kw["obstime"] = obstime
    return SkyCoord(frame=frame_obj(frame, equinox), **kw)


def written(frame: str, s: dict) -> dict:
    """A star as the fixture writes it, in its frame's names (null where not given)."""
    lon, lat, pml, pmb = FRAMES[frame]
    return {lon: s["lon"], lat: s["lat"], pml: s["pm_lon"], pmb: s["pm_lat"],
            "distance": s["distance"], "radial_velocity": s["rv"]}


def read_coord(c: SkyCoord, frame: str) -> dict:
    """A coordinate as Astropy gives it: null for what its data doesn't hold."""
    lon, lat, pml, pmb = FRAMES[frame]
    diff = c.data.differentials.get("s")
    has_pm = diff is not None and not isinstance(diff, RadialDifferential)
    # The data may be stored as Cartesian (a CartesianDifferential is a full velocity).
    has_rv = diff is not None and not isinstance(
        diff, (UnitSphericalCosLatDifferential, UnitSphericalDifferential)
    )
    has_distance = not isinstance(c.data, UnitSphericalRepresentation)
    return {
        lon: float(getattr(c, lon).deg),
        lat: float(getattr(c, lat).deg),
        pml: float(getattr(c, pml).to_value(MAS_YR)) if has_pm else None,
        pmb: float(getattr(c, pmb).to_value(MAS_YR)) if has_pm else None,
        "distance": float(c.distance.to_value(u.pc)) if has_distance else None,
        "radial_velocity": float(c.radial_velocity.to_value(KM_S)) if has_rv else None,
    }


def make_time(i: dict) -> Time:
    return Time(i["value"], format=i["format"], scale=i["scale"])


def jds(t) -> dict:
    return {"jd1": float(t._time.jd1), "jd2": float(t._time.jd2)}


def value_of(t: Time):
    v = t.value
    return str(v) if isinstance(v, (str, np.str_)) else float(v)


def quiet(fn):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return fn()


def time_input(i: dict | None) -> dict | None:
    """An input time and the TDB jd1, jd2 it is (from a fresh Time, so caching can't hide a
    warning from the case itself)."""
    if i is None:
        return None
    return {**i, "tdb": quiet(lambda: jds(make_time(i).tdb))}


def dt_input(d: dict | None) -> dict | None:
    """dt and the TimeDelta Time.__add__ makes of it (TimeDelta(quantity): format jd)."""
    if d is None:
        return None
    td = TimeDelta(d["value"] * DT_UNITS[d["unit"]])
    return {**d, "jd1": float(td._time.jd1), "jd2": float(td._time.jd2)}


def time_result(t: Time | None) -> dict | None:
    if t is None:
        return None
    return {"format": t.format, "value": value_of(t), "scale": t.scale, **jds(t),
            "tdb": quiet(lambda: jds(t.tdb))}


# ---------------------------------------------------------------------------------------------
# apply_space_motion


class PmsafeSpy:
    """Catch the arguments of every erfa.pmsafe call made while active. SkyCoord reads
    erfa.pmsafe from the module at call time (`import erfa` in sky_coordinate.py), so
    replacing the module attribute sees the exact call."""

    def __enter__(self):
        self.calls: list[tuple] = []
        self.original = erfa.pmsafe

        def spy(*args):
            self.calls.append(tuple(float(a) for a in args))
            return self.original(*args)

        erfa.pmsafe = spy
        return self

    def __exit__(self, *exc):
        erfa.pmsafe = self.original
        return False


PMSAFE_IN = ("ra1", "dec1", "pmr1", "pmd1", "px1", "rv1", "ep1a", "ep1b", "ep2a", "ep2b")
PMSAFE_OUT = ("ra2", "dec2", "pmr2", "pmd2", "px2", "rv2")


def pmsafe_entry(args: tuple) -> dict:
    """Astropy's call, made again through erfa.ufunc.pmsafe for its status."""
    res = erfa.ufunc.pmsafe(*args)
    return {
        "inputs": dict(zip(PMSAFE_IN, args)),
        "outputs": {k: float(v) for k, v in zip(PMSAFE_OUT, res[:6])},
        "status": int(res[6]),
    }


def motion_case(label, frame, equinox, s, obstime=None, new_obstime=None, dt=None) -> dict:
    return {"label": label, "frame": frame, "equinox": equinox, "star": s,
            "obstime": obstime, "new_obstime": new_obstime, "dt": dt}


def run_motion(case: dict) -> dict:
    frame, equinox, s = case["frame"], case["equinox"], case["star"]
    obstime = make_time(case["obstime"]) if case["obstime"] else None
    coord = make_coord(frame, equinox, s, obstime)
    kwargs: dict = {}
    if case["new_obstime"] is not None:
        kwargs["new_obstime"] = make_time(case["new_obstime"])
    if case["dt"] is not None:
        kwargs["dt"] = case["dt"]["value"] * DT_UNITS[case["dt"]["unit"]]

    with PmsafeSpy() as spy, warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            result = coord.apply_space_motion(**kwargs)
            error = None
        except Exception as e:  # noqa: BLE001 - every refusal is recorded
            result = None
            error = f"{type(e).__name__}: {e}"
    msgs: list[str] = []
    for w in caught:
        m = f"{w.category.__name__}: {w.message}"
        if m not in msgs:
            msgs.append(m)

    entry: dict = {
        "label": case["label"],
        "input": {
            "frame": frame,
            "equinox": equinox,
            **written(frame, s),
            "obstime": time_input(case["obstime"]),
            "new_obstime": time_input(case["new_obstime"]),
            "dt": dt_input(case["dt"]),
        },
    }
    if error is not None:
        if spy.calls:
            raise RuntimeError(f"{case['label']}: refused after calling pmsafe")
        entry["refused"] = True
        entry["error"] = error
    else:
        if len(spy.calls) != 1:
            raise RuntimeError(f"{case['label']}: {len(spy.calls)} pmsafe calls")
        call = pmsafe_entry(spy.calls[0])
        # The epochs Astropy passed are the TDB recorded for the input times.
        ep1 = {"jd1": call["inputs"]["ep1a"], "jd2": call["inputs"]["ep1b"]}
        ep2 = {"jd1": call["inputs"]["ep2a"], "jd2": call["inputs"]["ep2b"]}
        if entry["input"]["obstime"] and entry["input"]["obstime"]["tdb"] != ep1:
            raise RuntimeError(f"{case['label']}: obstime's TDB differs from ep1")
        if entry["input"]["new_obstime"] and entry["input"]["new_obstime"]["tdb"] != ep2:
            raise RuntimeError(f"{case['label']}: new_obstime's TDB differs from ep2")
        if result.frame.name != coord.frame.name or getattr(
            result, "equinox", None
        ) != getattr(coord, "equinox", None):
            raise RuntimeError(f"{case['label']}: the result changed frame")
        entry["pmsafe"] = call
        entry["result"] = {
            "frame": frame,
            "equinox": equinox,
            **read_coord(result, frame),
            "obstime": time_result(result.obstime),
        }
    if msgs:
        entry["warned"] = True
        entry["warnings"] = msgs
    return entry


def random_star(rng: random.Random, distance: bool = True, rv: bool = True) -> dict:
    """Uniform on the sky; proper motion 0 to 1000 mas/yr in a uniform direction; parallax
    log-uniform from 0.1 to 300 mas (written as a distance in pc); rv -200 to 200 km/s."""
    lon = 360.0 * rng.random()
    lat = math.degrees(math.asin(2.0 * rng.random() - 1.0))
    pm = 1000.0 * rng.random()
    theta = 2.0 * math.pi * rng.random()
    plx = 10.0 ** (-1.0 + rng.random() * math.log10(3000.0))
    v = -200.0 + 400.0 * rng.random()
    return star(lon, lat, pm * math.sin(theta), pm * math.cos(theta),
                1000.0 / plx if distance else None, v if rv else None)


def random_time(rng: random.Random, year: float) -> dict:
    """The Julian epoch `year` (1900 to 2100) in a random format and scale."""
    kind = pick(rng, ["jyear", "jyear_tdb", "jyear_tcb", "byear", "jd", "mjd", "isot",
                      "iso", "jyear_str"])
    jd = 2451545.0 + (year - 2000.0) * 365.25
    if kind == "jyear":
        return tin("jyear", year, "tt")
    if kind == "jyear_tdb":
        return tin("jyear", year, "tdb")
    if kind == "jyear_tcb":
        return tin("jyear", year, "tcb")
    if kind == "byear":
        return tin("byear", float(erfa.epb(jd, 0.0)), "tt")
    if kind == "jd":
        return tin("jd", jd, pick(rng, ["tdb", "tt"]))
    if kind == "mjd":
        return tin("mjd", jd - 2400000.5, "tt")
    if kind == "jyear_str":
        return tin("jyear_str", f"J{year:.3f}", "tt")
    # A calendar date and time in that year (UTC only where ERFA's table isn't dubious).
    y = int(year)
    mo = 1 + int(rng.random() * 12)
    d = 1 + int(rng.random() * 28)
    h, mi = int(rng.random() * 24), int(rng.random() * 60)
    sec = 60.0 * rng.random()
    sep = "T" if kind == "isot" else " "
    scale = "utc" if 1972 <= y <= 2025 and rng.random() < 0.5 else "tt"
    return tin(kind, f"{y:04d}-{mo:02d}-{d:02d}{sep}{h:02d}:{mi:02d}:{sec:06.3f}", scale)


def random_epochs(rng: random.Random) -> tuple[dict, dict | None, dict | None]:
    """An obstime and either a new_obstime or a dt (seconds or years, either sign), every
    epoch within 1900 to 2100."""
    y1 = 1900.0 + 200.0 * rng.random()
    y2 = 1900.0 + 200.0 * rng.random()
    t1 = random_time(rng, y1)
    mode = pick(rng, ["new_obstime", "dt_yr", "dt_s"])
    if mode == "new_obstime":
        return t1, random_time(rng, y2), None
    if mode == "dt_yr":
        return t1, None, dtin(y2 - y1, "yr")
    return t1, None, dtin((y2 - y1) * 31557600.0, "s")


def motion_cases() -> list[dict]:
    cases: list[dict] = []
    add = cases.append

    # Real stars, from SIMBAD's J2000 values.
    add(motion_case("Barnard's star, J2000 to J2016.0", "icrs", None, real("Barnard's star"),
                    J2000, tin("jyear_str", "J2016", "tt")))
    add(motion_case("Barnard's star, J2000 to B1900", "icrs", None, real("Barnard's star"),
                    J2000, tin("byear_str", "B1900", "tt")))
    add(motion_case("Barnard's star, J2000 to 2100.0 TDB", "icrs", None,
                    real("Barnard's star"), J2000, tin("jyear", 2100.0, "tdb")))
    add(motion_case("Barnard's star, dt +100 yr", "icrs", None, real("Barnard's star"),
                    J2000, dt=dtin(100.0, "yr")))
    add(motion_case("Proxima Centauri, J2000 to Gaia's J2016.0 (TCB)", "icrs", None,
                    real("Proxima Centauri"), J2000, tin("jyear", 2016.0, "tcb")))
    add(motion_case("Proxima Centauri, dt -1e9 s", "icrs", None, real("Proxima Centauri"),
                    J2000, dt=dtin(-1e9, "s")))
    add(motion_case("61 Cygni A, J2000 to 2100-01-01T00:00:00 TT", "icrs", None,
                    real("61 Cygni A"), J2000, tin("isot", "2100-01-01T00:00:00", "tt")))
    add(motion_case("61 Cygni A, dt -50 yr", "icrs", None, real("61 Cygni A"), J2000,
                    dt=dtin(-50.0, "yr")))
    add(motion_case("Kapteyn's star, J2000 to 1900-01-01 12:00:00 TT", "icrs", None,
                    real("Kapteyn's star"), J2000, tin("iso", "1900-01-01 12:00:00", "tt")))
    add(motion_case("Kapteyn's star, dt +16 yr", "icrs", None, real("Kapteyn's star"),
                    J2000, dt=dtin(16.0, "yr")))
    add(motion_case("Groombridge 1830, J2000 to J2050", "icrs", None,
                    real("Groombridge 1830"), J2000, tin("jyear_str", "J2050", "tt")))
    add(motion_case("Groombridge 1830, dt -100 yr", "icrs", None, real("Groombridge 1830"),
                    J2000, dt=dtin(-100.0, "yr")))
    add(motion_case("Vega, J2000 to Hipparcos's J1991.25", "icrs", None, real("Vega"),
                    J2000, tin("jyear", 1991.25, "tt")))
    add(motion_case("Sirius, J2000 to JD 2488069.5 TDB", "icrs", None, real("Sirius"),
                    J2000, tin("jd", 2488069.5, "tdb")))
    add(motion_case("Sirius, dt 3155760000 s (100 Julian years)", "icrs", None,
                    real("Sirius"), J2000, dt=dtin(3155760000.0, "s")))
    add(motion_case("Sirius, dt 100 yr", "icrs", None, real("Sirius"), J2000,
                    dt=dtin(100.0, "yr")))
    add(motion_case("HE 0437-5439, a hypervelocity star in the halo (rv 723 km/s, "
                    "parallax 0.0409 mas), J2000 to J2100", "icrs", None,
                    real("HE 0437-5439"), J2000, tin("jyear_str", "J2100", "tt")))
    add(motion_case("HE 0437-5439, dt -100 yr", "icrs", None, real("HE 0437-5439"), J2000,
                    dt=dtin(-100.0, "yr")))
    add(motion_case("HD 140283, a nearby halo star, J2000 to MJD 15020.0 TT", "icrs", None,
                    real("HD 140283"), J2000, tin("mjd", 15020.0, "tt")))
    add(motion_case("Polaris, near the north pole, J2000 to J2100", "icrs", None,
                    real("Polaris"), J2000, tin("jyear_str", "J2100", "tt")))
    add(motion_case("sigma Octantis, near the south pole, J2000 to J1900", "icrs", None,
                    real("sigma Octantis"), J2000, tin("jyear_str", "J1900", "tt")))
    add(motion_case("85 Pegasi, near RA 0, dt -100 yr", "icrs", None, real("85 Pegasi"),
                    J2000, dt=dtin(-100.0, "yr")))

    # Edge cases.
    add(motion_case("crossing RA 0 eastward", "icrs", None,
                    star(359.9995, 10.0, 900.0, 100.0, 20.0, 30.0), J2000,
                    dt=dtin(10.0, "yr")))
    add(motion_case("crossing RA 0 westward, no distance", "icrs", None,
                    star(0.0003, -5.0, -900.0, 0.0, None, -12.0), J2000,
                    dt=dtin(10.0, "yr")))
    add(motion_case("crossing the north pole (0.18 arcsec from it, 500 mas/yr north)",
                    "icrs", None, star(45.0, 89.99995, 0.0, 500.0, 10.0, 5.0), J2000,
                    dt=dtin(1.0, "yr")))
    add(motion_case("at the north pole, proper motion in dec only", "icrs", None,
                    star(0.0, 90.0, 0.0, 100.0, 50.0, 10.0), J2000, dt=dtin(10.0, "yr")))
    add(motion_case("near the south pole, proper motion in RA only", "icrs", None,
                    star(200.0, -89.9999, 800.0, 0.0, 15.0, -20.0), J2000,
                    dt=dtin(50.0, "yr")))
    add(motion_case("zero proper motion, no distance, no rv: doesn't move", "icrs", None,
                    star(10.0, 20.0, 0.0, 0.0), J2000, dt=dtin(100.0, "yr")))
    add(motion_case("zero proper motion with a distance, no rv: doesn't move", "icrs",
                    None, star(10.0, 20.0, 0.0, 0.0, 10.0), J2000,
                    tin("jyear_str", "J2100", "tt")))
    add(motion_case("zero proper motion, distance and rv: only the distance changes",
                    "icrs", None, star(123.0, -45.0, 0.0, 0.0, 10.0, 100.0), J2000,
                    dt=dtin(100.0, "yr")))
    add(motion_case("distance and rv, no proper motion given (RadialDifferential)", "icrs",
                    None, star(10.0, 20.0, None, None, 10.0, 20.0), J2000,
                    dt=dtin(10.0, "yr")))
    add(motion_case("a parallax too small for the proper motion (pmsafe overrides it)",
                    "icrs", None, star(150.0, 30.0, 800.0, -600.0, 5000.0, 50.0), J2000,
                    dt=dtin(50.0, "yr")))
    add(motion_case("rv above half the speed of light (pmsafe's excessive velocity)", "icrs",
                    None, star(80.0, -10.0, 50.0, 20.0, 100.0, 200000.0), J2000,
                    dt=dtin(10.0, "yr")))

    # Barnard's star back from J2016.0 to J2000, starting from Astropy's J2016.0 result.
    first = run_motion(cases[0])["result"]
    back = star(first["ra"], first["dec"], first["pm_ra_cosdec"], first["pm_dec"],
                first["distance"], first["radial_velocity"])
    add(motion_case("Barnard's star, back from J2016.0 (Astropy's result) to J2000", "icrs",
                    None, back, tin("jyear_str", "J2016", "tt"), J2000))

    rng = random.Random(SEED)
    # Seeded random stars with every value.
    for _ in range(18):
        t1, t2, dt = random_epochs(rng)
        add(motion_case("random", "icrs", None, random_star(rng), t1, t2, dt))
    # Without a distance, without an rv, without either.
    for label, dist, rv in [("random, no distance", False, True),
                            ("random, no rv", True, False),
                            ("random, no distance and no rv", False, False)]:
        for _ in range(5):
            t1, t2, dt = random_epochs(rng)
            add(motion_case(label, "icrs", None, random_star(rng, dist, rv), t1, t2, dt))

    # No obstime: dt only, J2000 assumed for the interval, and no obstime on the result.
    add(motion_case("no obstime, dt +25 yr", "icrs", None, random_star(rng), None,
                    dt=dtin(25.0, "yr")))
    add(motion_case("no obstime, no distance, dt -3e9 s", "icrs", None,
                    random_star(rng, distance=False), None, dt=dtin(-3e9, "s")))
    add(motion_case("no obstime, Galactic, no rv, dt +100 yr", "galactic", None,
                    random_star(rng, rv=False), None, dt=dtin(100.0, "yr")))

    # Other frames.
    for frame, equinox, dist, rv in [
        ("fk5", "J2000", True, True),
        ("fk5", "J2000", True, False),
        ("fk5", "J2000", False, True),
        ("fk5", "J2000", False, False),
        ("fk5", "B1950", True, True),
        ("fk5", "B1950", True, True),
        ("fk5", "B1950", False, True),
        ("fk5", "B1950", True, False),
        ("galactic", None, True, True),
        ("galactic", None, True, True),
        ("galactic", None, False, True),
        ("galactic", None, False, False),
        ("barycentricmeanecliptic", "J2000", True, True),
        ("barycentricmeanecliptic", "J2000", False, False),
        ("barycentricmeanecliptic", "J2050", True, True),
        ("supergalactic", None, True, True),
    ]:
        t1, t2, dt = random_epochs(rng)
        what = [] if dist and rv else (["no distance"] if not dist else []) + (
            ["no rv"] if not rv else [])
        label = f"random, {frame_key(frame, equinox)}" + "".join(f", {w}" for w in what)
        add(motion_case(label, frame, equinox, random_star(rng, dist, rv), t1, t2, dt))
    # FK5 at B1950 from its own epoch, as an old catalog would give it.
    add(motion_case("fk5@B1950 from obstime B1950 to J2000", "fk5", "B1950",
                    random_star(rng), tin("byear_str", "B1950", "tt"), J2000))

    # Refused.
    add(motion_case("refused: no velocity", "icrs", None, star(10.0, 20.0), J2000,
                    dt=dtin(10.0, "yr")))
    add(motion_case("refused: a distance but no velocity", "icrs", None,
                    star(10.0, 20.0, None, None, 10.0), J2000, dt=dtin(10.0, "yr")))
    add(motion_case("refused: an rv but no proper motion and no distance", "icrs", None,
                    star(10.0, 20.0, None, None, None, 20.0), J2000, dt=dtin(10.0, "yr")))
    add(motion_case("refused: new_obstime without an obstime", "icrs", None,
                    star(10.0, 20.0, 100.0, -50.0, 10.0, 20.0), None,
                    tin("jyear_str", "J2016", "tt")))
    add(motion_case("refused: both new_obstime and dt", "icrs", None,
                    star(10.0, 20.0, 100.0, -50.0, 10.0, 20.0), J2000,
                    tin("jyear_str", "J2016", "tt"), dtin(16.0, "yr")))
    add(motion_case("refused: neither new_obstime nor dt", "icrs", None,
                    star(10.0, 20.0, 100.0, -50.0, 10.0, 20.0), J2000))
    return cases


# ---------------------------------------------------------------------------------------------
# Transforms


def icrs_of(frame: str, equinox: str | None, lon: float, lat: float) -> tuple[float, float]:
    c = make_coord(frame, equinox, star(lon, lat), None).icrs
    return float(c.ra.deg), float(c.dec.deg)


def transform_inputs() -> list[tuple[str, dict]]:
    gc = icrs_of("galactic", None, 0.0, 0.0)
    ngp = icrs_of("galactic", None, 0.0, 90.0)
    ngp_near = icrs_of("galactic", None, 30.0, 90.0 - 1.0 / 3600.0)
    sgp = icrs_of("galactic", None, 0.0, -90.0)
    nep = icrs_of("barycentricmeanecliptic", "J2000", 0.0, 90.0)
    nsgp = icrs_of("supergalactic", None, 0.0, 90.0)
    out: list[tuple[str, dict]] = [
        ("ICRS north pole, no distance", star(0.0, 90.0, 100.0, 50.0)),
        ("ICRS north pole, distance and rv", star(0.0, 90.0, 100.0, 50.0, 10.0, -20.0)),
        ("ICRS south pole, no distance", star(0.0, -90.0, -300.0, 200.0)),
        ("ra 0, dec 0", star(0.0, 0.0, 1000.0, -500.0, 5.0, 50.0)),
        ("ra just below 360", star(359.9999999999, -10.0, 250.0, 250.0, 100.0)),
        ("Galactic center (Astropy's l=0, b=0), Sgr A*'s proper motion",
         star(*gc, -3.156, -5.585, 8178.0)),
        ("north Galactic pole (Astropy's b=90), exactly", star(*ngp, 120.0, -80.0)),
        ("1 arcsec from the north Galactic pole", star(*ngp_near, 120.0, -80.0, 30.0, 15.0)),
        ("south Galactic pole (Astropy's b=-90), exactly", star(*sgp, -60.0, 40.0, 200.0,
                                                                -5.0)),
        ("north ecliptic pole (J2000)", star(*nep, 10.0, 10.0, 50.0, 1.0)),
        ("north supergalactic pole", star(*nsgp, -40.0, 70.0, None, 100.0)),
    ]
    for name in STARS:
        out.append((name, real(name)))
    rng = random.Random(SEED + 1)
    for label, dist, rv, n in [("random", True, True, 8),
                               ("random, no rv", True, False, 5),
                               ("random, no distance", False, True, 4),
                               ("random, no distance and no rv", False, False, 4)]:
        out += [(label, random_star(rng, dist, rv)) for _ in range(n)]
    return out


def capture_warnings(fn):
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        result = fn()
    return result, [f"{w.category.__name__}: {w.message}" for w in caught]


def transforms_section() -> list[dict]:
    out = []
    for label, s in transform_inputs():
        c = make_coord("icrs", None, s, None)
        entry: dict = {"label": label, "from": "icrs", "input": written("icrs", s)}
        msgs: list[str] = []
        for frame, equinox in TRANSFORM_TARGETS:
            t, w = capture_warnings(lambda f=frame, e=equinox: c.transform_to(frame_obj(f, e)))
            entry[frame_key(frame, equinox)] = read_coord(t, frame)
            msgs += [m for m in w if m not in msgs]
        if msgs:
            entry["warned"] = True
            entry["warnings"] = msgs
        out.append(entry)
    return out


def inverse_section() -> list[dict]:
    rng = random.Random(SEED + 2)
    plan = [
        ("galactic", None, True, True),
        ("galactic", None, True, False),
        ("galactic", None, False, True),
        ("galactic", None, False, False),
        ("fk5", "J2000", True, True),
        ("fk5", "J2000", False, True),
        ("fk5", "J2000", True, False),
        ("fk5", "B1950", True, True),
        ("fk5", "B1950", False, False),
        ("fk5", "B1950", True, True),
        ("barycentricmeanecliptic", "J2050", True, True),
        ("supergalactic", None, True, True),
    ]
    out = []
    for frame, equinox, dist, rv in plan:
        s = random_star(rng, dist, rv)
        c = make_coord(frame, equinox, s, None)
        t, w = capture_warnings(lambda c=c: c.icrs)
        what = [] if dist and rv else (["no distance"] if not dist else []) + (
            ["no rv"] if not rv else [])
        entry: dict = {
            "label": "random" + "".join(f", {x}" for x in what),
            "from": frame_key(frame, equinox),
            "input": written(frame, s),
            "icrs": read_coord(t, "icrs"),
        }
        if w:
            entry["warned"] = True
            entry["warnings"] = w
        out.append(entry)
    return out


# ---------------------------------------------------------------------------------------------
# What the TypeScript side must reproduce: Astropy's own arithmetic, checked case by case.

DEG = float(u.deg.to(u.rad))
MAS = float((1.0 * MAS_YR).to_value(u.rad / u.yr))
RAD_DEG = float(u.rad.to(u.deg))
RAD_MAS = float((1.0 * u.rad / u.yr).to_value(MAS_YR))


def exactness(motion: list[dict]) -> dict:
    """For ICRS cases, which simple formulas give Astropy's pmsafe inputs and results to the
    bit, and how far the others are."""
    tally: dict[str, list] = {}

    def note(key: str, ok: bool, gap: float = 0.0):
        n, total, worst = tally.get(key, [0, 0, 0.0])
        tally[key] = [n + int(bool(ok)), total + 1, max(worst, float(gap))]

    for e in motion:
        i = e["input"]
        if e.get("refused") or i["frame"] != "icrs" or i["pm_ra_cosdec"] is None:
            continue
        p, r = e["pmsafe"]["inputs"], e["pmsafe"]["outputs"]
        res = e["result"]
        kind = "with distance" if i["distance"] is not None else "no distance"
        kind += ", with rv" if i["radial_velocity"] is not None else ", no rv"
        ra1, dec1 = i["ra"] * DEG, i["dec"] * DEG
        note(f"ra1 == ra * DEG ({kind})", p["ra1"] == ra1, abs(p["ra1"] - ra1))
        note(f"dec1 == dec * DEG ({kind})", p["dec1"] == dec1, abs(p["dec1"] - dec1))
        pmr1 = i["pm_ra_cosdec"] / math.cos(i["dec"] * DEG) * MAS
        gap = abs(p["pmr1"] - pmr1) / abs(pmr1) if pmr1 else abs(p["pmr1"])
        note(f"pmr1 == pm_ra_cosdec / cos(dec * DEG) * MAS ({kind}), relative", p["pmr1"] == pmr1,
             gap)
        pmd1 = i["pm_dec"] * MAS
        gap = abs(p["pmd1"] - pmd1) / abs(pmd1) if pmd1 else abs(p["pmd1"])
        note(f"pmd1 == pm_dec * MAS ({kind}), relative", p["pmd1"] == pmd1, gap)
        if i["distance"] is not None:
            note("px1 == 1 / distance", p["px1"] == 1.0 / i["distance"])
        else:
            note("px1 == 0 (no distance)", p["px1"] == 0.0)
        if i["radial_velocity"] is not None:
            note("rv1 == radial_velocity", p["rv1"] == i["radial_velocity"])
        else:
            note(f"rv1 == 0 ({kind}), largest |rv1| in km/s", p["rv1"] == 0.0, abs(p["rv1"]))
        # Results.
        ra, dec = r["ra2"] * RAD_DEG, r["dec2"] * RAD_DEG
        note(f"result ra == ra2 * RAD_DEG ({kind})", res["ra"] == ra, abs(res["ra"] - ra))
        note(f"result dec == dec2 * RAD_DEG ({kind})", res["dec"] == dec, abs(res["dec"] - dec))
        pmra = r["pmr2"] * math.cos(r["dec2"]) * RAD_MAS
        gap = abs(res["pm_ra_cosdec"] - pmra) / abs(pmra) if pmra else abs(res["pm_ra_cosdec"])
        note("result pm_ra_cosdec == pmr2 * cos(dec2) * RAD_MAS, relative",
             res["pm_ra_cosdec"] == pmra, gap)
        note("result pm_dec == pmd2 * RAD_MAS", res["pm_dec"] == r["pmd2"] * RAD_MAS)
        if i["distance"] is not None:
            note("result distance == 1 / px2", res["distance"] == 1.0 / r["px2"])
        else:
            note("result distance null (no distance)", res["distance"] is None)
        note("result radial_velocity == rv2", res["radial_velocity"] == r["rv2"])
    return {k: {"exact": n, "of": total, "largest_gap": worst}
            for k, (n, total, worst) in tally.items()}


# ---------------------------------------------------------------------------------------------


def equinox_meta() -> dict:
    return {eq: {"jd1_tt": float(Time(eq).tt._time.jd1),
                 "jd2_tt": float(Time(eq).tt._time.jd2)} for eq in EQUINOXES}


def main() -> None:
    cases = motion_cases()
    motion = [run_motion(c) for c in cases]
    transforms = transforms_section()
    inverse = inverse_section()

    iers_opened = any(
        getattr(cls, "iers_table", None) is not None
        for cls in (iers.IERS, iers.IERS_A, iers.IERS_B, iers.IERS_Auto)
    )
    if iers_opened:
        raise RuntimeError("an IERS table was opened; the fixture must not depend on one")

    statuses: dict[str, int] = {}
    for e in motion:
        if not e.get("refused"):
            k = str(e["pmsafe"]["status"])
            statuses[k] = statuses.get(k, 0) + 1
    statuses = dict(sorted(statuses.items()))
    status_with_distance = sum(
        1 for e in motion if not e.get("refused") and e["pmsafe"]["status"] & 1
        and e["input"]["distance"] is not None
    )
    pmsafe_warned = sum(
        1 for e in motion if any('"pmsafe"' in w for w in e.get("warnings", []))
    )
    rv_from_nothing = [
        abs(e["result"]["radial_velocity"]) for e in motion
        if not e.get("refused") and e["input"]["radial_velocity"] is None
    ]
    no_dist_rv = [
        abs(e["result"]["radial_velocity"]) for e in motion
        if not e.get("refused") and e["input"]["radial_velocity"] is None
        and e["input"]["distance"] is None
    ]

    fixture = {
        "meta": {
            "astropy": astropy.__version__,
            "pyerfa": erfa.__version__,
            "erfa": erfa.version.erfa_version,
            "numpy": np.__version__,
            "python": platform.python_version(),
            "generated": datetime.datetime.now(datetime.UTC).date().isoformat(),
            "command": COMMAND,
            "seed": SEED,
            "offline": (
                "astropy.utils.iers.conf.auto_download = False and "
                "astropy.utils.data.conf.allow_internet = False, set before the coordinates "
                "are imported. Every epoch goes to TDB, which needs no UT1, and the run "
                "checks that no IERS table was opened."
            ),
            "iers_table_opened": iers_opened,
            "units": (
                "Longitudes and latitudes in degrees (longitudes wrapped to [0, 360)), "
                "proper motions in mas/yr with the cos(latitude) factor (Astropy's "
                "pm_ra_cosdec, pm_l_cosb, pm_sgl_cossgb, pm_lon_coslat), distances in pc, "
                "radial velocities in km/s. null: not given, or not held by Astropy's result "
                "(a UnitSphericalRepresentation has no distance; a UnitSpherical "
                "differential has no radial velocity)."
            ),
            "frames": {
                frame_key(f, None): dict(zip(("lon", "lat", "pm_lon_coslat", "pm_lat"), names))
                for f, names in FRAMES.items()
            },
            "frame_rules": (
                "frame is icrs, fk5, galactic, supergalactic or barycentricmeanecliptic, with "
                "equinox (a jyear_str or byear_str in TT: J2000, J2050, B1950) for fk5 and "
                "the ecliptic; transform targets are keyed as in astropy-coords.json "
                "(fk5@B1950). Every transform here is a rotation matrix (the same matrices "
                "as astropy-coords.json's transforms); velocities go through it as Cartesian "
                "differentials: the spherical differential is turned into a Cartesian one "
                "with the position's unit vectors (e_lon = (-sin lon, cos lon, 0), e_lat = "
                "(-sin lat cos lon, -sin lat sin lon, cos lat), e_r), rotated, and turned "
                "back by dotting with the new position's unit vectors (BaseDifferential."
                "to_cartesian / from_cartesian, astropy/coordinates/transformations/affine.py)."
            ),
            "equinoxes": equinox_meta(),
            "times": (
                "An input time is {format, value, scale} as generate_time.py writes it "
                "(Time(value, format=format, scale=scale)), and tdb: its jd1 and jd2 after "
                "Time.tdb, which are exactly the ep1a, ep1b (obstime) or ep2a, ep2b "
                "(new_obstime) Astropy passed to pmsafe (checked). dt is {value, unit} with "
                "unit s or yr (Astropy's u.yr, the Julian year: 365.25 d), and jd1, jd2 of "
                "TimeDelta(value * unit), the delta Time.__add__ makes of it: format jd, "
                "from quantity_day_frac (seconds: day_frac(value, 0, divisor=86400); years: "
                "day_frac(value, 0, factor=365.25), error-free products). The new time is "
                "obstime + dt, added in the obstime's scale (UTC: in TAI, then back to UTC) "
                "and kept in its format; then .tdb. A result obstime gives its format, value "
                "(at Astropy's default precision for string formats), scale, its own jd1 "
                "and jd2, and tdb."
            ),
            "motion": (
                "SkyCoord(frame, lon, lat, proper motions, distance, radial_velocity, "
                "obstime).apply_space_motion(new_obstime=... or dt=...), "
                "astropy/coordinates/sky_coordinate.py. It refuses (ValueError) unless "
                "exactly one of new_obstime and dt is given, when the coordinate has no "
                "velocity differential, and for new_obstime without an obstime. With dt and "
                "no obstime it takes Time('J2000') (TT) as the start, only to time the "
                "interval, and the result has no obstime; with dt and an obstime the result's "
                "obstime is obstime + dt; with new_obstime it is new_obstime, the object "
                "passed. Then: t1.tdb, t2.tdb; icrsrep = self.icrs.represent_as("
                "SphericalRepresentation, SphericalDifferential); px = "
                "icrsrep.distance.to_value(arcsec, parallax()), 0.0 if that is not a length; "
                "rv = d_distance.to_value(km/s), 0.0 if that is not a speed; erfa.pmsafe(lon "
                "rad, lat rad, d_lon rad/yr, d_lat rad/yr, px, rv, t1.jd1, t1.jd2, t2.jd1, "
                "t2.jd2); the result is ICRS(ra2, dec2, pm_ra=pmr2, pm_dec=pmd2, "
                "distance=Distance(parallax=px2 arcsec) or None when px was 0.0, "
                "radial_velocity=rv2, differential_type=SphericalDifferential) transformed "
                "back to the input's frame, with the input's differential_type (the cos(lat) "
                "one). pmsafe gives pmsafe's inputs as Astropy passed them (caught by "
                "replacing erfa.pmsafe while the call ran), its outputs and status, by "
                "erfa.ufunc.pmsafe with the same inputs. warned: true marks a case where "
                "Astropy warned (warnings lists them): ERFA's 'dubious year' from taiutc "
                "when a TT or TCB time goes to TDB (Time._get_delta_tdb_tt computes a UTC "
                "fraction of day, which TDB - TT doesn't use, so it is harmless) outside "
                "1960 to about 2028, and pmsafe's own warnings for statuses 1 and 2. "
                "refused: true gives the exception."
            ),
            "observed": {
                "pm_ra_without_cos_dec": (
                    "Astropy divides out cos(dec) by re-representing the ICRS differential as "
                    "a SphericalDifferential: with a radial velocity the differential is a "
                    "SphericalCosLatDifferential, whose represent_as takes the shortcut "
                    "d_lon = d_lon_coslat / np.cos(lat), which in float is "
                    "pm_ra_cosdec / cos(dec * DEG) * MAS bit for bit; without one it is a "
                    "UnitSphericalCosLatDifferential, which has no shortcut to "
                    "SphericalDifferential and goes through Cartesian (v = pm_ra_cosdec e_lon "
                    "+ pm_dec e_lat, times the distance if any, then d_lon = v . e_lon / "
                    "(r cos lat)), equal only to rounding; and with no distance the position "
                    "itself goes through Cartesian and back too (UnitSphericalRepresentation."
                    "represent_as has no shortcut when a differential class is asked for). "
                    "exactness gives the counts."
                ),
                "result_in_icrs": (
                    "Back in ICRS the result is pmsafe's outputs times Astropy's factors: "
                    "ra2 * RAD_DEG, dec2 * RAD_DEG, pm_ra_cosdec = pmr2 * cos(dec2) * RAD_MAS, "
                    "pm_dec = pmd2 * RAD_MAS, distance = 1 / px2 pc and radial_velocity = "
                    "rv2, all bit for bit when the input had a distance; without one the "
                    "position is read back through Cartesian and can be an ulp off. In "
                    "another frame the ICRS result is rotated as in transforms."
                ),
                "no_distance_in_transforms": (
                    "A coordinate with no distance (UnitSphericalRepresentation) is rotated "
                    "on the unit sphere: its proper motions go through the Cartesian "
                    "differential at unit, dimensionless distance and come back as cos(lat) "
                    "proper motions, and a radial velocity (SphericalCosLatDifferential's "
                    "d_distance) is taken off before the rotation and put back unchanged "
                    "(affine.py, _apply_transform); the result still has no distance. With "
                    "a distance and no rv the differential stays a "
                    "UnitSphericalCosLatDifferential (rotated through the dimensional one "
                    "with d_distance 0), so no rv appears."
                ),
                "radial_velocity_when_none_given": (
                    "apply_space_motion always builds its result with radial_velocity = "
                    "pmsafe's rv2, so a coordinate given no rv comes back with one: pmsafe "
                    "starts from rv 0, and rv2 is the perspective change over the interval. "
                    "With no distance pmsafe works at the parallax it substitutes (status 1: "
                    "max(5e-7 arcsec, 326 * the proper motion in radians per year), a "
                    "transverse speed of about 3000 km/s) and the result's rv comes from that "
                    "fictitious distance: up to "
                    f"{max(no_dist_rv) if no_dist_rv else 0.0!r} km/s here, while the "
                    "result still has no distance (Distance is None when px was 0.0). The "
                    f"largest |rv| on a result given none is {max(rv_from_nothing)!r} km/s. "
                    "A Cartesian round trip can also leave a residue as the rv pmsafe is "
                    "given (see exactness: rv1 with a distance and no rv)."
                ),
                "pmsafe_status": (
                    f"Over the {sum(statuses.values())} cases that ran, pmsafe returned "
                    f"{statuses} (status: count). Status 1 (distance overridden) is every "
                    "coordinate without a distance, and any whose parallax is under 326 times "
                    "its proper motion in radians per year (a transverse speed over about "
                    f"3000 km/s): {status_with_distance} cases had a distance and were still "
                    "overridden, and their result distance is 1 / px2 of the substituted "
                    "parallax, not the one given. Status 2 is the case with an rv over half "
                    "the speed of light: pmsafe sets the whole space velocity to zero, so the "
                    "star stays put and the result's proper motions and rv are 0. Astropy "
                    "only turned each nonzero status into an ErfaWarning "
                    f"({pmsafe_warned} cases) and used the outputs as they were."
                ),
                "near_the_poles": (
                    "At a frame's pole the longitude is whatever atan2 of rounding residues "
                    "gives, and the split of the proper motion between the two components "
                    "follows it: compare the total proper motion there (the 'exactly' pole "
                    "cases in transforms), not each component."
                ),
            },
            "exactness": {
                "constants": {
                    "DEG": DEG,
                    "MAS": MAS,
                    "RAD_DEG": RAD_DEG,
                    "RAD_MAS": RAD_MAS,
                    "meaning": (
                        "DEG = u.deg.to(u.rad), MAS = (mas/yr).to(rad/yr), RAD_DEG = "
                        "u.rad.to(u.deg), RAD_MAS = (rad/yr).to(mas/yr): Astropy's factors. "
                        "Each check below is a formula, evaluated left to right in doubles, "
                        "against Astropy's value over the ICRS motion cases with a proper "
                        "motion: exact counts the cases equal to the bit, largest_gap is the "
                        "largest difference (relative where it says so, else absolute)."
                    ),
                },
                "checks": exactness(motion),
            },
            "transforms": (
                "Coordinates given in ICRS with proper motions (and a distance and an rv "
                "where given), each SkyCoord.transform_to every target frame, read in that "
                "frame's names. The poles and centers were placed with Astropy's own "
                "transforms (as astropy-coords.json does). Real stars are those of motion, "
                "at J2000."
            ),
            "inverse_transforms": (
                "Random coordinates given in Galactic, FK5 (J2000, B1950), the ecliptic "
                "(J2050) and Supergalactic, transformed to ICRS (SkyCoord.icrs)."
            ),
            "stars": (
                "Real stars are SIMBAD's values as our harvest holds them (simbad.basic, "
                "2026): ICRS at epoch J2000, Gaia DR3 except Vega, Sirius and Polaris "
                "(Hipparcos 2007), each distance 1000 / parallax(mas) pc. Random stars: "
                "uniform on the sky, proper motion 0 to 1000 mas/yr in a uniform direction, "
                "parallax log-uniform from 0.1 to 300 mas written as a distance, rv uniform "
                "from -200 to 200 km/s, epochs between 1900 and 2100."
            ),
        },
        "motion": motion,
        "transforms": transforms,
        "inverse_transforms": inverse,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(fixture, f, indent=1, allow_nan=False, ensure_ascii=False)
        f.write("\n")
    counts = {k: len(v) for k, v in fixture.items() if k != "meta"}
    print(f"Wrote {OUT}: {counts}")
    refused = [e["label"] for e in motion if e.get("refused")]
    warned = sum(1 for e in motion if e.get("warned"))
    print(f"pmsafe status: {statuses}; motion warned: {warned}; refused: {len(refused)}")


if __name__ == "__main__":
    main()
