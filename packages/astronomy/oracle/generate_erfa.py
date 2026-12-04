"""Write cross-check fixtures for the @arcosmos/erfa package, computed by pyerfa.

Run from the repo root:

    uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate_erfa.py

Each function gets its own seeded generator (Python's `random.Random`, seeded with a string
naming the function, and only `.random()` used), so adding a function never changes another's
cases. Every number is written as Python's repr gives it: nothing is rounded.
"""

from __future__ import annotations

import datetime
import json
import math
import platform
import random
import warnings
from collections.abc import Callable
from pathlib import Path

import erfa
import erfa.version
import numpy as np

REPO = Path(__file__).resolve().parents[3]
OUT = REPO / "packages" / "erfa" / "test" / "fixtures" / "pyerfa.json"
COMMAND = (
    "uv run --project packages/astronomy/oracle python "
    "packages/astronomy/oracle/generate_erfa.py"
)
SEED = 20261202
N = 20  # random cases per function

PI = math.pi
J2000 = 2451545.0
MJD0 = 2400000.5
CENTURY_DAYS = 100.0 * 365.25


# ---------------------------------------------------------------------------------------------
# Inputs


def rng_for(name: str) -> random.Random:
    return random.Random(f"{SEED}:{name}")


def uniform(rng: random.Random, lo: float, hi: float) -> float:
    return lo + (hi - lo) * rng.random()


def pick(rng: random.Random, seq: list):
    return seq[int(rng.random() * len(seq))]


def angle(rng: random.Random) -> float:
    """Anywhere in +-4 pi."""
    return uniform(rng, -4.0 * PI, 4.0 * PI)


def sphere(rng: random.Random) -> tuple[float, float]:
    """A direction uniform on the sphere: longitude in [0, 2 pi), latitude in radians."""
    return 2.0 * PI * rng.random(), math.asin(2.0 * rng.random() - 1.0)


def vec(rng: random.Random) -> list[float]:
    return [uniform(rng, -10.0, 10.0) for _ in range(3)]


def rotation(rng: random.Random) -> list[list[float]]:
    """A rotation matrix uniform over SO(3), from a uniform unit quaternion (Shoemake)."""
    u1, u2, u3 = rng.random(), rng.random(), rng.random()
    x = math.sqrt(1.0 - u1) * math.sin(2.0 * PI * u2)
    y = math.sqrt(1.0 - u1) * math.cos(2.0 * PI * u2)
    z = math.sqrt(u1) * math.sin(2.0 * PI * u3)
    w = math.sqrt(u1) * math.cos(2.0 * PI * u3)
    return [
        [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - z * w), 2.0 * (x * z + y * w)],
        [2.0 * (x * y + z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - x * w)],
        [2.0 * (x * z - y * w), 2.0 * (y * z + x * w), 1.0 - 2.0 * (x * x + y * y)],
    ]


def arbitrary(rng: random.Random) -> list[list[float]]:
    return [vec(rng) for _ in range(3)]


def matrix(rng: random.Random, i: int) -> list[list[float]]:
    """Rotation matrices for even cases, arbitrary 3x3 for odd ones."""
    return rotation(rng) if i % 2 == 0 else arbitrary(rng)


def date(rng: random.Random) -> list[float]:
    """A two-part TT Julian date within 100 years of J2000: (J2000, days from it) or
    (MJD zero, the Modified Julian Date)."""
    days = uniform(rng, -CENTURY_DAYS, CENTURY_DAYS)
    if rng.random() < 0.5:
        return [J2000, days]
    return [MJD0, 51544.5 + days]


def dms(deg: float, minutes: float = 0.0, seconds: float = 0.0) -> float:
    return math.radians(deg + minutes / 60.0 + seconds / 3600.0)


def hms_rad(h: float, m: float = 0.0, s: float = 0.0) -> float:
    return (h + m / 60.0 + s / 3600.0) * PI / 12.0


# ---------------------------------------------------------------------------------------------
# Outputs


def plain(x):
    """pyerfa's return values as plain JSON: tuples and arrays to lists, numpy scalars to
    floats or ints, a sign byte to "+" or "-", a structured (h, m, s, f) record to a list."""
    if isinstance(x, tuple | list):
        return [plain(v) for v in x]
    if isinstance(x, np.void):
        return [int(x[name]) for name in x.dtype.names]
    if isinstance(x, np.ndarray):
        if x.dtype.names:
            return [int(x[name]) for name in x.dtype.names]
        if x.ndim == 0:
            return plain(x[()])
        return [plain(v) for v in x]
    if isinstance(x, bytes | np.bytes_):
        return x.decode("ascii")
    if isinstance(x, np.integer):
        return int(x)
    if isinstance(x, np.floating | float):
        return float(x)
    if isinstance(x, int):
        return x
    raise TypeError(f"Unexpected pyerfa output {x!r} ({type(x).__name__})")


def as_numpy(arg):
    """Lists (vectors, matrices) go to pyerfa as float arrays; the rest as given."""
    if isinstance(arg, list):
        return np.array(arg, dtype=float)
    return arg


# Each function's pyerfa name, and a maker of its input sets, in ERFA's argument order.
Spec = tuple[str, Callable[[], list[list]]]


def cases_anp() -> list[list]:
    rng = rng_for("anp")
    edges = [[0.0], [-0.0], [PI], [-PI], [2.0 * PI], [-2.0 * PI], [4.0 * PI], [-1e-17]]
    return edges + [[angle(rng)] for _ in range(N)]


def cases_anpm() -> list[list]:
    rng = rng_for("anpm")
    edges = [[0.0], [-0.0], [PI], [-PI], [2.0 * PI], [-2.0 * PI], [3.0 * PI], [-3.0 * PI]]
    return edges + [[angle(rng)] for _ in range(N)]


def cases_s2c() -> list[list]:
    rng = rng_for("s2c")
    edges = [[0.0, PI / 2.0], [1.0, -PI / 2.0], [0.0, 0.0]]
    return edges + [[angle(rng), uniform(rng, -PI / 2.0, PI / 2.0)] for _ in range(N)]


def cases_c2s() -> list[list]:
    rng = rng_for("c2s")
    edges = [
        [[0.0, 0.0, 0.0]],
        [[0.0, 0.0, 5.0]],
        [[0.0, 0.0, -1.0]],
        [[-1.0, 0.0, 0.0]],
        [[-1.0, -0.0, 0.0]],
    ]
    return edges + [[vec(rng)] for _ in range(N)]


def cases_pair_of_vectors(name: str) -> Callable[[], list[list]]:
    def make() -> list[list]:
        rng = rng_for(name)
        return [[vec(rng), vec(rng)] for _ in range(N)]

    return make


def cases_one_vector(name: str) -> Callable[[], list[list]]:
    def make() -> list[list]:
        rng = rng_for(name)
        return [[[0.0, 0.0, 0.0]]] + [[vec(rng)] for _ in range(N)]

    return make


def cases_sxp() -> list[list]:
    rng = rng_for("sxp")
    return [[uniform(rng, -10.0, 10.0), vec(rng)] for _ in range(N)]


def cases_sepp() -> list[list]:
    rng = rng_for("sepp")
    a = vec(rng)
    edges = [
        [a, a],
        [a, [-2.0 * x for x in a]],
        [[0.0, 0.0, 0.0], a],
    ]
    return edges + [[vec(rng), vec(rng)] for _ in range(N)]


def cases_four_angles(name: str) -> Callable[[], list[list]]:
    def make() -> list[list]:
        rng = rng_for(name)
        al, ap = sphere(rng)
        edges = [
            [al, ap, al, ap],
            [0.0, PI / 2.0, 1.0, 0.0],
            [0.0, 0.0, PI, 0.0],
        ]
        return edges + [[*sphere(rng), *sphere(rng)] for _ in range(N)]

    return make


def cases_pap() -> list[list]:
    rng = rng_for("pap")
    a = vec(rng)
    edges = [
        [[0.0, 0.0, 0.0], vec(rng)],
        [a, a],
        [[0.0, 0.0, 1.0], [1.0, 0.0, 0.0]],
    ]
    return edges + [[vec(rng), vec(rng)] for _ in range(N)]


def cases_rotate(name: str) -> Callable[[], list[list]]:
    def make() -> list[list]:
        rng = rng_for(name)
        return [[angle(rng), matrix(rng, i)] for i in range(N)]

    return make


def cases_matrix_vector(name: str) -> Callable[[], list[list]]:
    def make() -> list[list]:
        rng = rng_for(name)
        return [[matrix(rng, i), vec(rng)] for i in range(N)]

    return make


def cases_rxr() -> list[list]:
    rng = rng_for("rxr")
    return [[matrix(rng, i), matrix(rng, i // 2)] for i in range(N)]


def cases_tr() -> list[list]:
    rng = rng_for("tr")
    return [[matrix(rng, i)] for i in range(N)]


def cases_icrs2g() -> list[list]:
    rng = rng_for("icrs2g")
    edges = [[0.0, PI / 2.0], [0.0, -PI / 2.0], [0.0, 0.0], [-1.0, 0.5], [7.0, -0.5]]
    return edges + [list(sphere(rng)) for _ in range(N)]


def cases_g2icrs() -> list[list]:
    rng = rng_for("g2icrs")
    edges = [[0.0, 0.0], [0.0, PI / 2.0], [0.0, -PI / 2.0], [PI, 0.0], [-1.0, 0.5]]
    return edges + [list(sphere(rng)) for _ in range(N)]


def cases_bi00() -> list[list]:
    return [[]]


def cases_dates(name: str) -> Callable[[], list[list]]:
    def make() -> list[list]:
        rng = rng_for(name)
        return [[J2000, 0.0]] + [date(rng) for _ in range(N)]

    return make


def cases_fw2m() -> list[list]:
    rng = rng_for("fw2m")
    out = []
    for i in range(N):
        if i % 2 == 0:
            gamb, phib, psib, epsa = (float(x) for x in erfa.pfw06(*date(rng)))
            out.append([gamb, phib, psib, epsa])
        else:
            out.append([uniform(rng, -PI, PI) for _ in range(4)])
    return out


def cases_date_and_direction(name: str) -> Callable[[], list[list]]:
    def make() -> list[list]:
        rng = rng_for(name)
        edges = [[J2000, 0.0, 0.0, 0.0], [J2000, 0.0, 0.0, PI / 2.0]]
        return edges + [[*date(rng), *sphere(rng)] for _ in range(N)]

    return make


def cases_epj2jd() -> list[list]:
    rng = rng_for("epj2jd")
    edges = [[2000.0], [1975.0], [2050.0], [1900.0]]
    return edges + [[uniform(rng, 1900.0, 2100.0)] for _ in range(N)]


def cases_epb2jd() -> list[list]:
    rng = rng_for("epb2jd")
    edges = [[1950.0], [1900.0], [2000.0]]
    return edges + [[uniform(rng, 1900.0, 2100.0)] for _ in range(N)]


NDPS = list(range(-2, 10))  # -2 to 9


def cases_a2af() -> list[list]:
    rng = rng_for("a2af")
    edges = [
        [4, dms(10, 59, 59.99999)],  # seconds round up into 11 deg 00 00.0000
        [2, 2.0 * PI - 1e-10],  # rounds up to 360 deg
        [0, -dms(1, 59, 59.6)],  # negative, rounds up to -2 deg
        [-1, dms(10, 59, 56.0)],  # to 10 arcsec: rounds up to 11 deg
        [-2, dms(10, 59.6)],  # to 1 arcmin: rounds up to 11 deg
        [9, dms(12, 30, 45.123456789)],
        [0, 0.0],
        [3, -0.0],
        [6, 4.0 * PI],
        [1, -4.0 * PI],
    ]
    return edges + [[NDPS[i % len(NDPS)], angle(rng)] for i in range(N)]


def cases_a2tf() -> list[list]:
    rng = rng_for("a2tf")
    edges = [
        [2, 2.0 * PI - 1e-10],  # rounds up to 24h
        [3, hms_rad(23, 59, 59.9996)],  # rounds up to 24h
        [4, hms_rad(5, 59, 59.99999)],  # rounds up to 6h
        [-1, hms_rad(5, 59, 56.0)],  # to 10 s: rounds up to 6h
        [-2, hms_rad(5, 59, 31.0)],  # to 1 min: rounds up to 6h
        [-2, hms_rad(5, 59, 29.0)],  # to 1 min: rounds down to 5h59m
        [0, -hms_rad(0, 0, 0.5)],
        [9, hms_rad(12, 30, 45.123456789)],
        [5, -0.0],
    ]
    return edges + [[NDPS[i % len(NDPS)], angle(rng)] for i in range(N)]


def cases_d2tf() -> list[list]:
    rng = rng_for("d2tf")
    edges = [
        [2, 0.99999999999],  # rounds up to 24h
        [4, -0.0],  # sign "+": ERFA tests days >= 0
        [0, -0.5],
        [1, 1.5],  # beyond a day: 36h
        [0, 0.00390625],  # 337.5 s exactly: a tie
        [0, 0.01171875],  # 1012.5 s exactly: a tie, ERFA rounds away from zero
        [3, -0.01171875],
        [-2, 0.5 + 30.0 / 86400.0],
        [9, 0.123456789],
    ]
    return edges + [[NDPS[i % len(NDPS)], uniform(rng, -10.0, 10.0)] for i in range(N)]


def cases_af2a() -> list[list]:
    rng = rng_for("af2a")
    edges = [
        ["-", 0, 30, 0.0],
        ["+", 0, 0, 0.0],
        ["-", 0, 0, 0.0],
        ["+", 359, 59, 59.999],
        ["-", 12, 30, 45.6],
    ]
    return edges + [
        [pick(rng, ["+", "-"]), int(rng.random() * 360), int(rng.random() * 60),
         60.0 * rng.random()]
        for _ in range(N)
    ]


def cases_tf2a() -> list[list]:
    rng = rng_for("tf2a")
    edges = [
        ["+", 12, 30, 45.6],
        ["-", 0, 0, 1.0],
        ["-", 0, 0, 0.0],
        ["+", 23, 59, 59.999],
    ]
    return edges + [
        [pick(rng, ["+", "-"]), int(rng.random() * 24), int(rng.random() * 60),
         60.0 * rng.random()]
        for _ in range(N)
    ]


# ---------------------------------------------------------------------------------------------
# Calendars and time scales

UTC_START = 2436934.5  # 1960 January 1: UTC begins, and eraDat's table
UTC_TRUSTED_END = 2462137.5  # 2029 January 1: eraDat calls later years dubious (IYV + 5)
DAYS_PER_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]


def utc_era_date(rng: random.Random) -> list[float]:
    """A two-part UTC date between 1960 and 2028, the years eraDat trusts: (J2000, days from
    it) or (MJD zero, the Modified Julian Date)."""
    jd = uniform(rng, UTC_START, UTC_TRUSTED_END)
    if rng.random() < 0.5:
        return [J2000, jd - J2000]
    return [MJD0, jd - MJD0]


def time_date(rng: random.Random, i: int) -> list[float]:
    """Even cases within 100 years of J2000 (UTC before 1960 or after 2028 is dubious), odd
    ones within the years eraDat trusts."""
    return date(rng) if i % 2 == 0 else utc_era_date(rng)


def mjd(iy: int, im: int, id: int, fraction: float = 0.0) -> list[float]:
    """A calendar date as (MJD zero, the Modified Julian Date), plus a fraction of a day."""
    djm0, djm, _ = erfa.ufunc.cal2jd(iy, im, id)
    return [float(djm0), float(djm) + fraction]


def utc(iy: int, im: int, id: int, ihr: int, imn: int, sec: float) -> list[float]:
    """A UTC date and time as ERFA's two-part quasi Julian Date (eraDtf2d)."""
    d1, d2, _ = erfa.ufunc.dtf2d("UTC", iy, im, id, ihr, imn, sec)
    return [float(d1), float(d2)]


def tai(utc_jd: list[float]) -> list[float]:
    a1, a2, _ = erfa.ufunc.utctai(*utc_jd)
    return [float(a1), float(a2)]


def ut1(utc_jd: list[float], dut1: float) -> list[float]:
    u1, u2, _ = erfa.ufunc.utcut1(*utc_jd, dut1)
    return [float(u1), float(u2)]


# UTC dates and times around the jumps in TAI-UTC, and at the edges of eraDat's years.
UTC_EDGES = [
    (2016, 12, 31, 0, 0, 0.0),  # a day 86401 s long
    (2016, 12, 31, 12, 0, 0.0),
    (2016, 12, 31, 23, 59, 59.0),
    (2016, 12, 31, 23, 59, 60.0),  # the latest leap second
    (2016, 12, 31, 23, 59, 60.5),
    (2017, 1, 1, 0, 0, 0.0),
    (1972, 1, 1, 0, 0, 0.0),  # leap seconds begin, TAI-UTC 10 s
    (1971, 12, 31, 23, 59, 60.05),  # within the last drift expression's 0.107758 s jump
    (1961, 7, 31, 23, 59, 59.9),  # the day before TAI-UTC fell by 0.05 s
    (1961, 3, 1, 12, 0, 0.0),  # drift era
    (1960, 1, 1, 0, 0, 0.0),  # UTC begins
    (1959, 6, 1, 12, 0, 0.0),  # before UTC: dubious
    (2029, 1, 1, 0, 0, 0.0),  # after IYV + 5: dubious
]

# UT1-UTC around the end of 2016: before the leap second, and after it.
DUT1_BEFORE = -0.4084
DUT1_AFTER = 0.5916


def cases_dat() -> list[list]:
    rng = rng_for("dat")
    edges = [
        [2003, 6, 1, 0.0],  # ERFA's test
        [2017, 9, 1, 0.0],
        [1959, 12, 31, 0.5],  # before UTC: zero, status 1
        [1960, 1, 1, 0.0],
        [1961, 1, 1, 0.0],  # the 5 ms step
        [1961, 7, 31, 0.999],
        [1961, 8, 1, 0.0],  # the -0.05 s step
        [1965, 3, 15, 0.25],
        [1968, 2, 1, 0.5],
        [1971, 12, 31, 1.0],  # fd = 1 is valid
        [1972, 1, 1, 0.0],
        [1972, 6, 30, 0.75],
        [1972, 7, 1, 0.0],
        [2016, 12, 31, 0.0],
        [2017, 1, 1, 0.0],
        [2028, 12, 31, 0.0],  # IYV + 5: still trusted
        [2029, 1, 1, 0.0],  # dubious: status 1
        [2100, 7, 1, 0.5],
        [2004, 2, 29, 0.0],
        [2003, 6, 1, -0.1],  # bad fraction: -4
        [2003, 6, 1, 1.5],  # -4
        [2003, 13, 1, 0.0],  # bad month: -2
        [2003, 0, 1, 0.0],  # -2
        [2003, 2, 29, 0.0],  # bad day: -3
        [2003, 4, 31, 0.0],  # -3
        [-5000, 1, 1, 0.0],  # bad year: -1
    ]
    return edges + [
        [1955 + int(rng.random() * 81), 1 + int(rng.random() * 12), 1 + int(rng.random() * 28),
         rng.random()]
        for _ in range(N)
    ]


def cases_cal2jd() -> list[list]:
    rng = rng_for("cal2jd")
    edges = [
        [2003, 6, 1],  # ERFA's test
        [2000, 2, 29],
        [1900, 2, 29],  # not a leap year: -3, JD computed
        [2100, 2, 29],
        [2400, 2, 29],
        [1582, 10, 10],  # proleptic Gregorian
        [0, 1, 1],
        [-1, 3, 1],  # negative years: C's integer division truncates toward zero
        [-1, 12, 31],
        [-4, 2, 29],
        [-100, 2, 29],  # -3
        [-400, 2, 29],
        [-4799, 1, 1],  # the earliest accepted
        [-4800, 12, 31],  # bad year: -1
        [2000, 0, 1],  # bad month: -2
        [2000, 13, 1],
        [2000, 1, 0],  # bad day: -3
        [2000, 1, 32],
        [9999, 12, 31],
    ]
    out = []
    for i in range(N):
        iy = (1900 + int(rng.random() * 201)) if i % 2 == 0 else (-4799 + int(rng.random() * 7800))
        out.append([iy, 1 + int(rng.random() * 12), 1 + int(rng.random() * 31)])
    return edges + out


def cases_jd2cal() -> list[list]:
    rng = rng_for("jd2cal")
    edges = [
        [2400000.5, 50123.9999],  # ERFA's test
        [J2000, 0.0],
        [2451544.5, 0.0],  # midnight
        [0.0, J2000],  # small part first
        [J2000, -0.5],
        [J2000, 0.49999999999999994],
        [J2000, -0.5000000000000001],
        [2451544.5, 1.0 - 2.0**-53],  # the fraction rounds to 1
        [2451545.5, -1e-17],
        [MJD0, -0.0],
        [0.0, 0.0],  # -4712 January 1, noon
        [-1000.3, 0.0],
        [-68569.5, 0.0],  # the earliest accepted
        [-68569.5, -1e-9],  # unacceptable: -1
        [-68570.0, 0.0],
        [J2000, 1e9],
        [5e8, 0.25],  # large, but within a 32-bit long (Windows) in eraJd2cal
    ]
    out = []
    for i in range(N):
        out.append([uniform(rng, -68569.5, 1721425.5), 0.0] if i % 4 == 3 else date(rng))
    return edges + out


def cases_jdcalf() -> list[list]:
    rng = rng_for("jdcalf")
    edges = [
        [4, 2400000.5, 50123.9999],  # ERFA's test
        [0, J2000, 0.0],
        [9, J2000, 0.123456789],
        [4, 2400000.5, 50123.99999999],  # rounds up into the next day
        [3, 2451544.5, 0.9999999],
        [2, 0.25, J2000],  # small part first
        [10, J2000, 0.25],  # ndp not 0-9: status 1, as 0
        [-1, J2000, 0.25],
        [4, -68570.0, 0.0],  # out of range: -1
    ]
    return edges + [[i % 10, *date(rng)] for i in range(N)]


def cases_dtf2d() -> list[list]:
    rng = rng_for("dtf2d")
    edges = [
        ["UTC", 1994, 6, 30, 23, 59, 60.13599],  # ERFA's test
        ["UTC", 2016, 12, 31, 23, 59, 60.0],
        ["UTC", 2016, 12, 31, 23, 59, 60.5],
        ["UTC", 2016, 12, 31, 23, 59, 60.999999],
        ["UTC", 2016, 12, 31, 23, 59, 61.0],  # after the day's end: status 2
        ["UTC", 2016, 12, 31, 12, 0, 0.0],  # noon of an 86401 s day
        ["UTC", 2017, 1, 1, 0, 0, 0.0],
        ["TT", 2016, 12, 31, 23, 59, 60.5],  # no leap seconds in TT: status 2
        ["TT", 2016, 12, 31, 23, 59, 59.5],
        ["utc", 2016, 12, 31, 23, 59, 60.5],  # scale is case-sensitive: status 2
        ["TAI", 2017, 1, 1, 0, 0, 0.0],
        ["UTC", 1971, 12, 31, 23, 59, 60.05],  # within the 0.107758 s jump
        ["UTC", 1971, 12, 31, 23, 59, 60.2],  # past it: status 2
        ["UTC", 1972, 1, 1, 0, 0, 0.0],
        ["UTC", 1961, 7, 31, 23, 59, 59.9],  # a day 0.05 s short
        ["UTC", 1961, 7, 31, 23, 59, 59.96],  # past its end: status 2
        ["UTC", 1961, 7, 15, 6, 30, 15.0],
        ["UTC", 1959, 6, 1, 12, 0, 0.0],  # before UTC: status 1
        ["UTC", 2030, 1, 1, 0, 0, 0.0],  # dubious year: status 1
        ["UTC", 2030, 6, 30, 23, 59, 60.5],  # both: status 3
        ["UTC", 2017, 1, 1, 24, 0, 0.0],  # bad hour: -4
        ["UTC", 2017, 1, 1, -1, 0, 0.0],
        ["UTC", 2017, 1, 1, 12, 60, 0.0],  # bad minute: -5
        ["UTC", 2017, 1, 1, 12, 0, -0.5],  # bad second: -6
        ["UTC", 2017, 13, 1, 0, 0, 0.0],  # bad month: -2
        ["TT", 2017, 2, 29, 0, 0, 0.0],  # bad day: -3
        ["UTC", -4800, 1, 1, 0, 0, 0.0],  # bad year: -1
    ]
    out = []
    for i in range(N):
        scale = "UTC" if i % 2 == 0 else "TT"
        iy = 1955 + int(rng.random() * 81) if scale == "UTC" else 1900 + int(rng.random() * 201)
        out.append([
            scale, iy, 1 + int(rng.random() * 12), 1 + int(rng.random() * 28),
            int(rng.random() * 24), int(rng.random() * 60), 60.0 * rng.random(),
        ])
    return edges + out


def cases_d2dtf() -> list[list]:
    rng = rng_for("d2dtf")
    leap = utc(2016, 12, 31, 23, 59, 60.5)
    edges = [
        ["UTC", 5, 2400000.5, 49533.99999],  # ERFA's test: 1994-06-30 23:59:60.13599
        ["UTC", 0, *leap],  # 60.5 at ndp 0: the scaled fraction falls just short, so 60
        ["UTC", 3, *leap],
        ["UTC", -1, *leap],  # to 10 s or coarser: always the next day
        ["TT", 3, *leap],  # the same numbers in TT
        ["UTC", 0, *utc(2016, 12, 31, 23, 59, 60.0)],
        ["UTC", 3, *utc(2016, 12, 31, 23, 59, 60.9999)],  # rounds to 61.000: the next day
        ["UTC", 0, *utc(2016, 12, 31, 23, 59, 59.6)],  # rounds to 60
        ["UTC", 3, *utc(2017, 1, 1, 0, 0, 0.0)],
        ["UTC", 2, *utc(1971, 12, 31, 23, 59, 60.05)],  # a jump under 0.5 s isn't a leap
        ["UTC", 3, *utc(1961, 7, 31, 23, 59, 59.9)],
        ["UTC", 3, *mjd(1957, 3, 1, 0.3)],  # before UTC: status 1
        ["UTC", 3, *mjd(2030, 3, 14, 0.5)],  # dubious year: status 1
        ["UTC", 0, *mjd(2030, 3, 14, 1.0 - 0.1 / 86400.0)],  # rounds into the next day: 0
        ["TT", 9, J2000, 0.0],
        ["TT", 0, 2451544.5, 0.99999999999],  # rounds up into the next day
        ["TT", -2, J2000, 0.25],
        ["UTC", 4, 0.25, 2457753.5],  # small part first
        ["UTC", 3, -68570.0, 0.0],  # unacceptable: -1
        ["TT", 3, J2000, 1e9],
    ]
    out = []
    for i in range(N):
        out.append(["UTC" if i % 4 < 2 else "TT", i % 10, *time_date(rng, i)])
    return edges + out


def cases_utctai() -> list[list]:
    rng = rng_for("utctai")
    edges = [
        [2453750.5, 0.892100694],  # ERFA's test
        [0.892100694, 2453750.5],  # small part first
        *(utc(*t) for t in UTC_EDGES),
        [-68570.0, 0.0],  # unacceptable: -1
    ]
    return edges + [time_date(rng, i) for i in range(N)]


def cases_taiutc() -> list[list]:
    rng = rng_for("taiutc")
    edges = [
        [2453750.5, 0.892482639],  # ERFA's test
        [0.892482639, 2453750.5],
        *(tai(utc(*t)) for t in UTC_EDGES),
        [-68570.0, 0.0],
    ]
    return edges + [time_date(rng, i) for i in range(N)]


def cases_utcut1() -> list[list]:
    rng = rng_for("utcut1")
    edges = [
        [2453750.5, 0.892100694, 0.3341],  # ERFA's test
        [0.892100694, 2453750.5, 0.3341],
        [*utc(2016, 12, 31, 23, 59, 60.5), DUT1_BEFORE],
        [*utc(2016, 12, 31, 23, 59, 59.0), DUT1_BEFORE],
        [*utc(2017, 1, 1, 0, 0, 0.5), DUT1_AFTER],
        [*utc(1972, 1, 1, 0, 0, 0.0), -0.04],
        [*utc(1961, 7, 31, 23, 59, 59.9), 0.0],
        [*utc(1959, 6, 1, 12, 0, 0.0), 0.0],  # before UTC: status 1
        [*utc(2030, 1, 1, 0, 0, 0.0), 0.1],  # dubious year: status 1
        [-68570.0, 0.0, 0.0],  # unacceptable: -1
    ]
    return edges + [[*time_date(rng, i), uniform(rng, -0.9, 0.9)] for i in range(N)]


def cases_ut1utc() -> list[list]:
    rng = rng_for("ut1utc")
    end_2016 = mjd(2016, 12, 31)[1]
    edges = [
        [2453750.5, 0.892104561, 0.3341],  # ERFA's test
        [0.892104561, 2453750.5, 0.3341],
        # Around the 2016 leap second, with UT1-UTC from before and from after it: close to a
        # leap second either is accepted (eraUt1utc Note 2).
        [MJD0, end_2016 + 0.5, DUT1_BEFORE],
        [MJD0, end_2016 + 1.0 - 0.5 / 86400.0, DUT1_BEFORE],
        [MJD0, end_2016 + 1.0 - 0.5 / 86400.0, DUT1_AFTER],
        [MJD0, end_2016 + 1.0 + 0.2 / 86400.0, DUT1_AFTER],
        [MJD0, end_2016 + 1.0 + 0.2 / 86400.0, DUT1_BEFORE],
        [*ut1(utc(2016, 12, 31, 23, 59, 60.5), DUT1_BEFORE), DUT1_BEFORE],
        [*mjd(1972, 1, 1), -0.04],
        [*mjd(1961, 7, 31, 0.99999), 0.0],
        [*mjd(1960, 1, 1, 0.25), 0.0],
        [*mjd(1957, 3, 1, 0.25), 0.0],  # before UTC: status 1
        [*mjd(2030, 3, 14, 0.25), 0.1],  # dubious year: status 1
        [-68570.0, 0.0, 0.0],  # unacceptable: -1
    ]
    return edges + [[*time_date(rng, i), uniform(rng, -0.9, 0.9)] for i in range(N)]


# The date pairs every scale shift gets: ERFA's test date in both orders (each part is the
# larger in turn), J2000 both ways, and the TT of TAI 1977 January 1.0, where TCG, TCB and TDB
# are tied to TT.
SHIFT_EDGES = [
    [2453750.5, 0.892482639],
    [0.892482639, 2453750.5],
    [J2000, 0.0],
    [0.0, J2000],
    [2443144.5, 0.0003725],
]


def cases_shift(name: str, lo: float | None = None, hi: float | None = None,
                test: float | None = None) -> Callable[[], list[list]]:
    """Two-part dates, and for the shifts that take one, a difference in seconds uniform in
    [lo, hi] (ERFA's test value with the edges)."""
    def make() -> list[list]:
        rng = rng_for(name)
        if lo is None:
            return [list(e) for e in SHIFT_EDGES] + [date(rng) for _ in range(N)]
        return [[*e, test] for e in SHIFT_EDGES] + [
            [*date(rng), uniform(rng, lo, hi)] for _ in range(N)
        ]

    return make


def cases_dtdb() -> list[list]:
    rng = rng_for("dtdb")
    edges = [
        [2448939.5, 0.123, 0.76543, 5.0123, 5525.242, 3190.0],  # ERFA's test
        [J2000, 0.0, 0.0, 0.0, 0.0, 0.0],  # geocenter: Fairhead & Bretagnon alone
        [0.123, 2448939.5, 0.76543, 5.0123, 5525.242, 3190.0],
        [J2000, 0.0, 1.25, -1.0, 6378.0, 0.0],  # ut past one day
        [J2000, 0.0, -0.3, 1.0, 0.0, -6357.0],
    ]
    return edges + [
        [*date(rng), rng.random(), uniform(rng, -PI, PI), uniform(rng, 0.0, 6.4e3),
         uniform(rng, -6.0e3, 6.0e3)]
        for _ in range(N)
    ]


def cases_era00() -> list[list]:
    rng = rng_for("era00")
    edges = [
        [2400000.5, 54388.0],  # ERFA's test
        [54388.0, 2400000.5],
        [J2000, 0.0],
        [0.0, J2000],
        [2454388.5, 0.0],
        [J2000, -36525.0],
    ]
    out = []
    for i in range(N):
        d = date(rng)
        out.append(d if i % 2 == 0 else [d[1], d[0]])
    return edges + out


def cases_gmst06() -> list[list]:
    rng = rng_for("gmst06")
    edges = [
        [2400000.5, 53736.0, 2400000.5, 53736.0],  # ERFA's test
        [J2000, 0.0, J2000, 64.184 / 86400.0],
        [0.25, 2451544.5, 2451544.5, 0.25 + 64.184 / 86400.0],
    ]
    out = []
    for _ in range(N):
        uta, utb = date(rng)
        out.append([uta, utb, uta, utb + uniform(rng, 30.0, 120.0) / 86400.0])
    return edges + out


FUNCTIONS: list[Spec] = [
    ("anp", cases_anp),
    ("anpm", cases_anpm),
    ("s2c", cases_s2c),
    ("c2s", cases_c2s),
    ("pdp", cases_pair_of_vectors("pdp")),
    ("pxp", cases_pair_of_vectors("pxp")),
    ("pm", cases_one_vector("pm")),
    ("pn", cases_one_vector("pn")),
    ("sxp", cases_sxp),
    ("ppp", cases_pair_of_vectors("ppp")),
    ("pmp", cases_pair_of_vectors("pmp")),
    ("sepp", cases_sepp),
    ("seps", cases_four_angles("seps")),
    ("pap", cases_pap),
    ("pas", cases_four_angles("pas")),
    ("rx", cases_rotate("rx")),
    ("ry", cases_rotate("ry")),
    ("rz", cases_rotate("rz")),
    ("rxp", cases_matrix_vector("rxp")),
    ("trxp", cases_matrix_vector("trxp")),
    ("rxr", cases_rxr),
    ("tr", cases_tr),
    ("icrs2g", cases_icrs2g),
    ("g2icrs", cases_g2icrs),
    ("bi00", cases_bi00),
    ("obl06", cases_dates("obl06")),
    ("pfw06", cases_dates("pfw06")),
    ("fw2m", cases_fw2m),
    ("pmat06", cases_dates("pmat06")),
    ("bp06", cases_dates("bp06")),
    ("ecm06", cases_dates("ecm06")),
    ("eqec06", cases_date_and_direction("eqec06")),
    ("eceq06", cases_date_and_direction("eceq06")),
    ("epj2jd", cases_epj2jd),
    ("epj", cases_dates("epj")),
    ("epb2jd", cases_epb2jd),
    ("epb", cases_dates("epb")),
    ("a2af", cases_a2af),
    ("a2tf", cases_a2tf),
    ("d2tf", cases_d2tf),
    ("af2a", cases_af2a),
    ("tf2a", cases_tf2a),
    ("dat", cases_dat),
    ("cal2jd", cases_cal2jd),
    ("jd2cal", cases_jd2cal),
    ("jdcalf", cases_jdcalf),
    ("dtf2d", cases_dtf2d),
    ("d2dtf", cases_d2dtf),
    ("utctai", cases_utctai),
    ("taiutc", cases_taiutc),
    ("utcut1", cases_utcut1),
    ("ut1utc", cases_ut1utc),
    ("taitt", cases_shift("taitt")),
    ("tttai", cases_shift("tttai")),
    ("tttcg", cases_shift("tttcg")),
    ("tcgtt", cases_shift("tcgtt")),
    ("tdbtcb", cases_shift("tdbtcb")),
    ("tcbtdb", cases_shift("tcbtdb")),
    ("tttdb", cases_shift("tttdb", -0.0017, 0.0017, -0.000201)),
    ("tdbtt", cases_shift("tdbtt", -0.0017, 0.0017, -0.000201)),
    ("taiut1", cases_shift("taiut1", -45.0, 5.0, -32.6659)),
    ("ut1tai", cases_shift("ut1tai", -45.0, 5.0, -32.6659)),
    ("ut1tt", cases_shift("ut1tt", -5.0, 200.0, 64.8499)),
    ("ttut1", cases_shift("ttut1", -5.0, 200.0, 64.8499)),
    ("dtdb", cases_dtdb),
    ("era00", cases_era00),
    ("gmst06", cases_gmst06),
]

# Functions whose cases record ERFA's int status. They are called through pyerfa's ufunc layer
# (erfa.ufunc), which returns the status after the outputs; pyerfa's wrappers would raise it
# (negative) or warn (positive) instead. af2a and tf2a, from before, go through the wrappers.
WITH_STATUS = {
    "dat", "cal2jd", "jd2cal", "jdcalf", "dtf2d", "d2dtf", "utctai", "taiutc", "utcut1",
    "ut1utc", "taitt", "tttai", "tttcg", "tcgtt", "tdbtcb", "tcbtdb", "tttdb", "tdbtt",
    "taiut1", "ut1tai", "ut1tt", "ttut1",
}


def defined_on_error(name: str, status: int) -> bool:
    """Whether C sets the outputs despite a negative status: eraDat returns zero (its Note 6),
    and eraCal2jd computes the JD for a bad day (-3)."""
    return name == "dat" or (name == "cal2jd" and status == -3)


def run(name: str, inputs: list) -> list:
    out = getattr(erfa, name)(*(as_numpy(a) for a in inputs))
    # Always a list of outputs, one per ERFA output, in ERFA's order.
    return plain(list(out)) if isinstance(out, tuple) else [plain(out)]


def run_with_status(name: str, inputs: list) -> tuple[list | None, int]:
    """ERFA's outputs and status, by pyerfa's ufunc. Where C leaves the outputs unset (a
    negative status), they are None."""
    *outputs, status = getattr(erfa.ufunc, name)(*(as_numpy(a) for a in inputs))
    status = int(status)
    if status < 0 and not defined_on_error(name, status):
        return None, status
    return plain(outputs), status


def case(name: str, inputs: list) -> dict:
    if name in WITH_STATUS:
        outputs, status = run_with_status(name, inputs)
        return {"function": name, "inputs": inputs, "outputs": outputs, "status": status}
    return {"function": name, "inputs": inputs, "outputs": run(name, inputs)}


def cases_section() -> list[dict]:
    out = []
    with warnings.catch_warnings():
        # A positive ERFA status reaches pyerfa's caller only as an ErfaWarning: make it an
        # error, so a case outside a function's valid range can't slip in.
        warnings.simplefilter("error", erfa.ErfaWarning)
        for name, make in FUNCTIONS:
            for inputs in make():
                out.append(case(name, inputs))
    return out


# A leap second ERFA's table doesn't have, at the start of 2027, for the cases that replace
# the table (eraSetLeapSeconds, through pyerfa's erfa.leap_seconds.set).
EXTRA_LEAP_SECOND = [2027, 1, 38.0]


def replaced_table_cases() -> list[tuple[str, list]]:
    end_2026 = mjd(2026, 12, 31)[1]
    leap = utc(2026, 12, 31, 23, 59, 60.5)
    return [
        ("dat", [2026, 12, 31, 0.0]),
        ("dat", [2027, 1, 1, 0.0]),
        ("dat", [2027, 6, 1, 0.5]),
        ("dat", [2016, 12, 31, 0.0]),
        ("dat", [1965, 3, 1, 0.5]),
        ("dat", [2035, 1, 1, 0.0]),  # still dubious: IYV doesn't move
        ("dtf2d", ["UTC", 2026, 12, 31, 23, 59, 60.5]),
        ("dtf2d", ["UTC", 2026, 12, 31, 23, 59, 61.0]),
        ("dtf2d", ["UTC", 2027, 1, 1, 0, 0, 0.0]),
        ("d2dtf", ["UTC", 3, *leap]),
        ("d2dtf", ["UTC", 0, *leap]),
        ("utctai", leap),
        ("utctai", utc(2027, 1, 1, 0, 0, 0.0)),
        ("taiutc", tai(leap)),
        ("utcut1", [*leap, -0.2]),
        ("ut1utc", [MJD0, end_2026 + 1.0 - 0.5 / 86400.0, -0.2]),
        ("ut1utc", [MJD0, end_2026 + 1.0 + 0.5 / 86400.0, 0.8]),
    ]


def leap_second_table() -> list[list]:
    return [
        [int(r["year"]), int(r["month"]), float(r["tai_utc"])] for r in erfa.leap_seconds.get()
    ]


def leap_seconds_section() -> dict:
    built_in = leap_second_table()
    table = [*built_in, EXTRA_LEAP_SECOND]
    cases = []
    try:
        erfa.leap_seconds.set(np.array([tuple(r) for r in table], dtype=erfa.dt_eraLEAPSECOND))
        assert leap_second_table() == table
        for name, inputs in replaced_table_cases():
            cases.append(case(name, inputs))
    finally:
        erfa.leap_seconds.set()
    assert leap_second_table() == built_in, "the built-in table wasn't restored"
    return {"built_in": built_in, "replaced": {"table": table, "cases": cases}}


def main() -> None:
    erfa.leap_seconds.set()  # ERFA's built-in table, whatever was set before
    cases = cases_section()
    leap_seconds = leap_seconds_section()
    counts: dict[str, int] = {}
    for c in cases:
        counts[c["function"]] = counts.get(c["function"], 0) + 1
    fixture = {
        "meta": {
            "pyerfa": erfa.__version__,
            "erfa": erfa.version.erfa_version,
            "sofa": erfa.version.sofa_version,
            "numpy": np.__version__,
            "python": platform.python_version(),
            "platform": platform.platform(),
            "generated": datetime.datetime.now(datetime.UTC).date().isoformat(),
            "command": COMMAND,
            "seed": SEED,
            "format": (
                "cases: one per call. function is pyerfa's name (eraBp06 is bp06). inputs "
                "are in ERFA's argument order: vectors as lists, matrices as lists of rows, a "
                "sign as \"+\" or \"-\". outputs is always a list, one entry per ERFA output "
                "in ERFA's argument order, as pyerfa returns them: a single output is a "
                "one-element list. a2af, a2tf and d2tf give their sign as \"+\" or \"-\" "
                "and their four fields as a list of ints. A -0.0 is written as -0.0. "
                "dtf2d and d2dtf take the time scale as a string (\"UTC\", \"TT\"); d2dtf "
                "gives its four fields (h, m, s, f) and jdcalf its (y, m, d, f) as a list of "
                "ints."
            ),
            "status": (
                "pyerfa's functions never return ERFA's status: a negative status raises "
                "ErfaError, a positive one is an ErfaWarning with the value still returned "
                "(af2a, tf2a out of range; dat's dubious year), and pyerfa turns cal2jd's -3 "
                "(bad day, JD computed) into a warning. The functions before dat (anp to tf2a) "
                "were called through those wrappers with warnings made errors, so each of "
                "their cases is within its function's valid range, has no status field, and "
                "af2a and tf2a outputs are the value alone. The calendar and time-scale "
                "functions that return a status in C (dat to ttut1, all but dtdb, era00 and "
                "gmst06) were called through pyerfa's ufunc layer (erfa.ufunc), which returns "
                "ERFA's status after the outputs: each case has status, ERFA's own (cal2jd's "
                "bad day is -3), and outputs without it. Where C leaves the outputs unset (a "
                "negative status) outputs is null, except dat (zero, its Note 6) and cal2jd's "
                "-3 (the JD is computed)."
            ),
            "inputs": {
                "angles": "uniform in [-4 pi, 4 pi]",
                "directions": (
                    "uniform on the sphere: longitude in [0, 2 pi), latitude asin(2u - 1)"
                ),
                "vectors": "components uniform in [-10, 10]",
                "matrices": (
                    "even cases: rotations, uniform over SO(3) from a unit quaternion "
                    "(Shoemake); odd cases: arbitrary 3x3, entries in [-10, 10]"
                ),
                "dates": (
                    "TT, two-part: (2451545.0, d) or (2400000.5, 51544.5 + d), d uniform "
                    "within 100 Julian years (36525 days) of J2000; plus J2000 itself"
                ),
                "epochs": "Julian and Besselian epochs uniform in [1900, 2100]",
                "ndp": "a2af, a2tf, d2tf: cycling -2 to 9, plus edges that round up",
                "fw2m": "even cases: pfw06's angles at a random date; odd: uniform in +-pi",
                "time": (
                    "dates as above for the scale shifts (taitt to ttut1), dtdb, era00 (odd "
                    "cases with the parts swapped) and gmst06 (TT = UT1 + 30 to 120 s). For "
                    "the UTC functions (utctai, taiutc, utcut1, ut1utc, d2dtf), even cases are "
                    "such dates (UTC before 1960 or after 2028 is a dubious year, status 1) "
                    "and odd ones uniform from 1960 to 2028, the years dat trusts. dat and "
                    "dtf2d: years 1955 to 2035 (dtf2d's TT cases 1900 to 2100), days 1 to 28, "
                    "times uniform; cal2jd: even cases 1900 to 2100, odd -4799 to 3000, days 1 "
                    "to 31 (some invalid: -3); jd2cal: every fourth case a JD from -68569.5 to "
                    "year 1. Differences in seconds: tttdb/tdbtt dtr in +-0.0017, taiut1/ut1tai "
                    "UT1-TAI in [-45, 5], ut1tt/ttut1 TT-UT1 in [-5, 200], utcut1/ut1utc UT1-UTC "
                    "in +-0.9; dtdb's site ut in [0, 1), elong in +-pi, u in [0, 6400] km and v "
                    "in +-6000 km. ndp: jdcalf and d2dtf cycle 0 to 9, d2dtf's scale UTC or TT."
                ),
            },
            "edges": (
                "Besides the random cases: anp/anpm at 0, -0, +-pi, +-2 pi and beyond "
                "(anp(-1e-17) is 2 pi, outside [0, 2 pi); anpm(pi) is -pi, anpm(-pi) is pi); "
                "c2s of zero, polar and (-1, -0, 0) vectors; pn and pm of zero; sepp, seps, "
                "pap and pas of identical points; a2af/a2tf/d2tf values that round up "
                "across fields and exact ties (ERFA's dnint rounds half away from zero). "
                "Calendars and time scales: ERFA's own test inputs; each part of a two-part "
                "date the larger in turn; UTC at and around the leap second of 2016 December "
                "31 (23:59:59, :60.0, :60.5, :61, 2017 January 1), the start of leap seconds "
                "(1972), the jumps of the drift era (1961 August 1, -0.05 s; 1972 January 1, "
                "+0.107758 s), UTC's start (1960), before it (1959) and after IYV + 5 (2029 "
                "on: dubious); d2dtf times that round up to 60 s, to the next day, and with "
                "ndp < 0; dtf2d's scale in lower case (not UTC to ERFA), past the day's end, "
                "and each bad field; cal2jd's leap years and negative years (C's integer "
                "division truncates toward zero); jd2cal's extremes (-68569.5 and 5e8: past "
                "about 5.4e8 eraJd2cal overflows a 32-bit long, as on Windows) and fractions "
                "next to 0.5 and 1; ut1utc with UT1-UTC from either side of a leap second."
            ),
            "precision": (
                "pyerfa runs the C library ERFA, built here with MSVC's math library. A "
                "line-for-line port matches to within a few ulp; compare with ERFA's own "
                "test tolerances, and integer fields exactly."
            ),
        },
        "cases": cases,
        "leap_seconds": leap_seconds,
    }
    fixture["meta"]["leap_seconds"] = (
        "leap_seconds.built_in is ERFA's built-in table (erfa.leap_seconds.get()) as rows of "
        "year, month, TAI-UTC in seconds: the cases above use it. leap_seconds.replaced has "
        "a table with one more leap second, at the start of 2027 (38 s), set through "
        "erfa.leap_seconds.set (eraSetLeapSeconds), and cases computed while it was in use, "
        "in the format above; the built-in table was restored after."
    )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(fixture, f, indent=1, allow_nan=False)
        f.write("\n")
    print(f"Wrote {OUT}: {len(cases)} cases")
    print(counts)


if __name__ == "__main__":
    main()
