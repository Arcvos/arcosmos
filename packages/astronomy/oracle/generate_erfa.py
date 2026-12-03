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
]


def run(name: str, inputs: list) -> list:
    out = getattr(erfa, name)(*(as_numpy(a) for a in inputs))
    # Always a list of outputs, one per ERFA output, in ERFA's order.
    return plain(list(out)) if isinstance(out, tuple) else [plain(out)]


def cases_section() -> list[dict]:
    out = []
    with warnings.catch_warnings():
        # A positive ERFA status reaches pyerfa's caller only as an ErfaWarning: make it an
        # error, so a case outside a function's valid range can't slip in.
        warnings.simplefilter("error", erfa.ErfaWarning)
        for name, make in FUNCTIONS:
            for inputs in make():
                out.append({"function": name, "inputs": inputs, "outputs": run(name, inputs)})
    return out


def main() -> None:
    cases = cases_section()
    counts: dict[str, int] = {}
    for case in cases:
        counts[case["function"]] = counts.get(case["function"], 0) + 1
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
                "and their four fields as a list of ints. A -0.0 is written as -0.0."
            ),
            "status": (
                "pyerfa never returns ERFA's status: a negative status raises ErfaError, a "
                "positive one is an ErfaWarning with the value still returned (af2a, tf2a "
                "out of range). Warnings were made errors here, so every case is within its "
                "function's valid range, and af2a and tf2a outputs are the value alone."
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
            },
            "edges": (
                "Besides the random cases: anp/anpm at 0, -0, +-pi, +-2 pi and beyond "
                "(anp(-1e-17) is 2 pi, outside [0, 2 pi); anpm(pi) is -pi, anpm(-pi) is pi); "
                "c2s of zero, polar and (-1, -0, 0) vectors; pn and pm of zero; sepp, seps, "
                "pap and pas of identical points; a2af/a2tf/d2tf values that round up "
                "across fields and exact ties (ERFA's dnint rounds half away from zero)."
            ),
            "precision": (
                "pyerfa runs the C library ERFA, built here with MSVC's math library. A "
                "line-for-line port matches to within a few ulp; compare with ERFA's own "
                "test tolerances, and integer fields exactly."
            ),
        },
        "cases": cases,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(fixture, f, indent=1, allow_nan=False)
        f.write("\n")
    print(f"Wrote {OUT}: {len(cases)} cases")
    print(counts)


if __name__ == "__main__":
    main()
