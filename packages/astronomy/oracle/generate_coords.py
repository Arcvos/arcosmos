"""Write test fixtures for the astronomy package's coordinates and angles, computed by Astropy.

Run from the repo root:

    uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate_coords.py

Directions are drawn from a seeded generator (Python's `random.Random`, only `.random()`), so
the fixture is the same on every run. Every number is written as Python's repr gives it:
nothing is rounded.
"""

from __future__ import annotations

import datetime
import json
import math
import platform
import random
import warnings
from decimal import Decimal
from pathlib import Path

import astropy
import astropy.units as u
import erfa
import numpy as np
from astropy.coordinates import (
    FK5,
    Angle,
    BarycentricMeanEcliptic,
    Galactic,
    SkyCoord,
    Supergalactic,
)
from astropy.coordinates.angles.utils import angular_separation
from astropy.coordinates.builtin_frames.utils import get_jd12
from astropy.time import Time

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "test" / "fixtures" / "astropy-coords.json"
COMMAND = (
    "uv run --project packages/astronomy/oracle python "
    "packages/astronomy/oracle/generate_coords.py"
)
SEED = 20261202

RANDOM_DIRECTIONS = 200
RANDOM_INVERSE_PER_FRAME = 6
RANDOM_SEPARATIONS = 70
CLOSE_SEPARATIONS = 10
RANDOM_FORMATS = 50

FK5_EQUINOXES = ["J2000", "J1975", "J2050", "B1950"]
ECLIPTIC_EQUINOXES = ["J2000", "J2050"]


def pick(rng: random.Random, seq: list):
    """A seeded choice that uses only `.random()`, whose stream Python keeps stable."""
    return seq[int(rng.random() * len(seq))]


def sphere_point(rng: random.Random) -> tuple[float, float]:
    """A direction uniform on the sphere, in degrees."""
    lon = 360.0 * rng.random()
    lat = math.degrees(math.asin(2.0 * rng.random() - 1.0))
    return lon, lat


def lonlat(coord, lon: str, lat: str) -> dict:
    return {lon: float(getattr(coord, lon).deg), lat: float(getattr(coord, lat).deg)}


# ---------------------------------------------------------------------------------------------
# Transforms


def galactic_to_icrs(l: float, b: float) -> tuple[float, float]:
    c = SkyCoord(l=l * u.deg, b=b * u.deg, frame="galactic").icrs
    return float(c.ra.deg), float(c.dec.deg)


def transform_points() -> list[tuple[str, float, float]]:
    rng = random.Random(SEED)
    points = []
    gc = galactic_to_icrs(0.0, 0.0)
    gac = galactic_to_icrs(180.0, 0.0)
    ngp = galactic_to_icrs(0.0, 90.0)
    sgp = galactic_to_icrs(0.0, -90.0)
    points += [
        ("north pole", 0.0, 90.0),
        ("north pole, ra 123.456", 123.456, 90.0),
        ("south pole", 0.0, -90.0),
        ("ra 0, dec 0", 0.0, 0.0),
        ("ra 0", 0.0, 23.4392911),
        ("ra just below 360", 359.9999999999, -10.0),
        ("ra the largest double below 360", math.nextafter(360.0, 0.0), 45.0),
        ("dec +89.9999", 45.0, 89.9999),
        ("dec -89.9999", 300.0, -89.9999),
        ("Galactic center (Astropy's l=0, b=0)", *gc),
        ("Galactic anticenter (Astropy's l=180, b=0)", *gac),
        ("north Galactic pole (Astropy's b=90)", *ngp),
        ("south Galactic pole (Astropy's b=-90)", *sgp),
    ]
    for _ in range(RANDOM_DIRECTIONS):
        points.append(("random", *sphere_point(rng)))
    return points


def transforms_section() -> tuple[list[dict], float]:
    points = transform_points()
    ra = np.array([p[1] for p in points])
    dec = np.array([p[2] for p in points])
    icrs = SkyCoord(ra=ra * u.deg, dec=dec * u.deg, frame="icrs")

    columns: dict[str, list[dict]] = {}
    gal = icrs.galactic
    columns["galactic"] = [lonlat(c, "l", "b") for c in gal]
    dl, db = erfa.icrs2g(np.radians(ra), np.radians(dec))
    columns["galactic_erfa"] = [
        {"l": float(math.degrees(x)), "b": float(math.degrees(y))} for x, y in zip(dl, db)
    ]
    columns["supergalactic"] = [lonlat(c, "sgl", "sgb") for c in icrs.supergalactic]
    for eq in FK5_EQUINOXES:
        frame = FK5(equinox=Time(eq))
        columns[f"fk5@{eq}"] = [lonlat(c, "ra", "dec") for c in icrs.transform_to(frame)]
    for eq in ECLIPTIC_EQUINOXES:
        frame = BarycentricMeanEcliptic(equinox=Time(eq))
        columns[f"barycentricmeanecliptic@{eq}"] = [
            lonlat(c, "lon", "lat") for c in icrs.transform_to(frame)
        ]

    # Astropy's Galactic against ERFA's, as an angle on the sky.
    gap = angular_separation(
        np.radians(gal.l.deg), np.radians(gal.b.deg), dl, db
    )
    max_mas = float(np.max(gap) * 180.0 / math.pi * 3.6e6)

    out = []
    for i, (label, r, d) in enumerate(points):
        entry: dict = {"label": label, "icrs": {"ra": float(r), "dec": float(d)}}
        for key, values in columns.items():
            entry[key] = values[i]
        out.append(entry)
    return out, max_mas


def inverse_section() -> list[dict]:
    rng = random.Random(SEED + 1)
    frames = [
        ("galactic", lambda lon, lat: SkyCoord(l=lon * u.deg, b=lat * u.deg, frame="galactic"),
         ("l", "b")),
        ("fk5@J1975", lambda lon, lat: SkyCoord(
            ra=lon * u.deg, dec=lat * u.deg, frame=FK5(equinox=Time("J1975"))), ("ra", "dec")),
        ("barycentricmeanecliptic@J2050", lambda lon, lat: SkyCoord(
            lon=lon * u.deg, lat=lat * u.deg,
            frame=BarycentricMeanEcliptic(equinox=Time("J2050"))), ("lon", "lat")),
    ]
    out = []
    for name, make, (lon_name, lat_name) in frames:
        cases = [("origin of the frame", 0.0, 0.0)]
        cases += [("random", *sphere_point(rng)) for _ in range(RANDOM_INVERSE_PER_FRAME)]
        for label, lon, lat in cases:
            c = make(lon, lat).icrs
            out.append(
                {
                    "label": label,
                    "from": name,
                    "coords": {lon_name: float(lon), lat_name: float(lat)},
                    "icrs": {"ra": float(c.ra.deg), "dec": float(c.dec.deg)},
                }
            )
    return out


# ---------------------------------------------------------------------------------------------
# Separations


def offset(ra: float, dec: float, pa_deg: float, sep: u.Quantity) -> tuple[float, float]:
    c = SkyCoord(ra=ra * u.deg, dec=dec * u.deg).directional_offset_by(pa_deg * u.deg, sep)
    return float(c.ra.deg), float(c.dec.deg)


def separation_pairs() -> list[tuple[str, tuple[float, float], tuple[float, float]]]:
    rng = random.Random(SEED + 2)
    pairs = []
    a = sphere_point(rng)
    pairs.append(("identical points", a, a))
    pairs.append(("identical points at the north pole", (0.0, 90.0), (0.0, 90.0)))
    a = sphere_point(rng)
    pairs.append(("antipodal", a, ((a[0] + 180.0) % 360.0, -a[1])))
    pairs.append(("antipodal on the equator", (0.0, 0.0), (180.0, 0.0)))
    pairs.append(("the poles", (0.0, 90.0), (0.0, -90.0)))
    pairs.append(("both near the north pole, across it", (10.0, 89.99), (190.0, 89.99)))
    pairs.append(("both near the south pole", (0.0, -89.9999), (90.0, -89.9999)))
    pairs.append(("from the north pole", (0.0, 90.0), (45.0, 0.0)))
    pairs.append(("to the north pole", (45.0, 0.0), (0.0, 90.0)))
    pairs.append(("across ra 0", (359.9, 0.0), (0.1, 0.0)))
    pairs.append(("due north", (10.0, 20.0), (10.0, 21.0)))
    pairs.append(("due south", (10.0, 20.0), (10.0, 19.0)))
    pairs.append(("due east", (10.0, 0.0), (11.0, 0.0)))
    pairs.append(("due west", (10.0, 0.0), (9.0, 0.0)))
    for label, sep in [
        ("1e-10 rad", 1e-10 * u.rad),
        ("1 mas", 1.0 * u.mas),
        ("179.99999 deg", 179.99999 * u.deg),
    ]:
        for _ in range(2):
            a = sphere_point(rng)
            pa = 360.0 * rng.random()
            pairs.append((f"separated by {label}", a, offset(*a, pa, sep)))
    for _ in range(CLOSE_SEPARATIONS):
        a = sphere_point(rng)
        pa = 360.0 * rng.random()
        sep = 10.0 ** (-3.0 + 3.0 * rng.random()) * u.deg  # 3.6 arcsec to 1 deg
        pairs.append(("close", a, offset(*a, pa, sep)))
    for _ in range(RANDOM_SEPARATIONS):
        pairs.append(("random", sphere_point(rng), sphere_point(rng)))
    return pairs


def separations_section() -> list[dict]:
    out = []
    for label, a, b in separation_pairs():
        ca = SkyCoord(ra=a[0] * u.deg, dec=a[1] * u.deg, frame="icrs")
        cb = SkyCoord(ra=b[0] * u.deg, dec=b[1] * u.deg, frame="icrs")
        out.append(
            {
                "label": label,
                "a": {"ra": float(a[0]), "dec": float(a[1])},
                "b": {"ra": float(b[0]), "dec": float(b[1])},
                "separation": float(ca.separation(cb).deg),
                "position_angle": float(ca.position_angle(cb).deg),
            }
        )
    return out


# ---------------------------------------------------------------------------------------------
# Angle parsing

D, H = "deg", "hourangle"
HINTS = {None: None, D: u.deg, H: u.hourangle}

PARSE = [
    # Sexagesimal with letters
    ("12h30m45.6s", None),
    ("12h30m45.6s", D),
    ("12h30m45.6s", H),
    ("12h30m", None),
    ("12h 30m 45.6s", None),
    ("12h30m45.6", None),
    ("12h30.5m", None),
    ("12h30", None),
    ("-12h30m", None),
    ("1h", None),
    ("-12d30m45s", None),
    ("+41d12m00s", None),
    ("12d30m45.6s", H),
    ("10d30.5m", None),
    ("359d59m59.999s", None),
    ("-00h00m01s", None),
    ("0d0m0s", None),
    ("-0d0m0s", None),
    ("-0d30m", None),
    ("  12d  ", None),
    # Colons and spaces
    ("12:30:45.6", H),
    ("12:30:45.6", D),
    ("-12:30:45.6", D),
    ("+12:30:45.6", H),
    ("-0:30:00", D),
    ("0:0:0.5", D),
    ("12:30", H),
    ("12:30", D),
    ("1:2:3", D),
    ("12 30 45.6", D),
    ("12 30 45.6", H),
    ("12 30", D),
    ("12:30:45.6h", None),
    ("12 30 45.6 hours", None),
    ("12:30:45.6 deg", None),
    # Decimal with a unit
    ("1.5d", None),
    ("1.5d", H),
    ("1.5 deg", None),
    ("1.5deg", None),
    ("1.5 degree", None),
    ("1.5 degrees", None),
    ("12.5h", None),
    ("12.5 hour", None),
    ("12.5 hours", None),
    ("12.5hr", None),
    (".5d", None),
    ("1.5e-3 deg", None),
    ("-1.5e-3 deg", None),
    ("1.5E2d", None),
    ("-370.5 deg", None),
    ("400d", None),
    ("1.5 rad", None),
    ("1.5 rad", D),
    ("1.5 radian", None),
    ("1.5 radians", None),
    ("1.5°", None),
    ("-12.5d", None),
    ("+12.5d", None),
    ("12 h 30 m 45.6 s", None),
    ("12H30M45S", None),
    ("12D30M", None),
    ("90 arcmin", None),
    ("5400 arcsec", None),
    ("1.5 mas", None),
    ("30'", None),
    ('45"', None),
    # Bare numbers with a hint
    ("12.5", D),
    ("12.5", H),
    ("-12.5", D),
    # Unicode
    ("12°30′45″", None),
    ("45°", None),
    ("45°30′", None),
    ("-45°30′15.5″", None),
    ("45d30'15\"", None),
    ("12ʰ30ᵐ45.6ˢ", None),
    ("−12d30m", None),
    # Directions
    ("10d30m00sS", None),
    ("10d30m00sN", None),
    ("12h30mW", None),
    ("45.5dW", None),
    # Out of range: warnings or accepted as written
    ("12h60m", None),
    ("12d30m60s", None),
    ("24h", None),
    ("24h00m", None),
    ("25h", None),
    # Refused
    ("12 30 45.6", None),
    ("12.5", None),
    ("", None),
    ("abc", D),
    ("12h30m45.6s extra", None),
    ("1e3 deg", None),
    ("12d61m", None),
    ("12d30m61s", None),
    ("25h00m", None),
    ("12:30:45:6", D),
    ("12°°", None),
    ("--12d", None),
    ("12.5.5d", None),
    ("1.5 parsec", None),
    ("1,5 deg", None),
    ("12d 30 45", None),
    ("12h30m45.6sN", None),
]


def angle_parsing_section() -> list[dict]:
    out = []
    for string, hint in PARSE:
        entry: dict = {"string": string, "unit": hint}
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            try:
                a = Angle(string, HINTS[hint])
            except Exception as e:  # noqa: BLE001 - every refusal is recorded
                entry["refused"] = True
                entry["error"] = f"{type(e).__name__}: {e}"
            else:
                entry["value"] = float(a.value)
                entry["angle_unit"] = a.unit.to_string()
                entry["deg"] = float(a.to_value(u.deg))
        if caught:
            entry["warnings"] = [f"{w.category.__name__}: {w.message}" for w in caught]
        out.append(entry)
    return out


# ---------------------------------------------------------------------------------------------
# Angle formatting

UNITS = {D: u.deg, H: u.hourangle}


def fmt(x: float, unit: str, sep: str | tuple[str, ...] | None, precision: int | None, alwayssign: bool,
        pad: bool, label: str) -> dict:
    a = Angle(x, u.deg)
    kwargs: dict = {"unit": UNITS[unit], "precision": precision, "alwayssign": alwayssign,
                    "pad": pad}
    if sep is not None:
        kwargs["sep"] = sep
    return {
        "label": label,
        "deg": float(x),
        "options": {
            "unit": unit, "sep": list(sep) if isinstance(sep, tuple) else sep, "precision": precision, "alwayssign": alwayssign,
            "pad": pad,
        },
        "value": float(a.to_value(UNITS[unit])),
        "string": str(a.to_string(**kwargs)),
    }


def seconds_of(x: float) -> float:
    """The seconds field as Astropy's _decimal_to_sexagesimal computes it."""
    df, _ = math.modf(abs(x))
    mf, _ = math.modf(df * 60.0)
    return mf * 60.0


def tie_cases() -> list[dict]:
    """Angles whose seconds field is an exact decimal tie at some precision (a 5 in the first
    digit dropped, nothing after). Python rounds those to even; JavaScript's toFixed rounds
    them up. Found by search over multiples of 2^-12 degree, so the fields are exact."""
    out = []
    seen_precisions: set[int] = set()
    for n in range(1, 4096 * 8):
        x = 10.0 + n / 4096.0
        s = seconds_of(x)
        for p in range(0, 7):
            if p in seen_precisions:
                continue
            # An exact tie: the double's exact decimal value times 10^p is k + 1/2, and
            # k is even, so round-half-even goes down where rounding half up goes up.
            scaled = Decimal(s) * 10**p
            k = int(scaled)
            if scaled - k != Decimal("0.5") or k % 2 != 0:
                continue
            seen_precisions.add(p)
            out.append(fmt(x, D, None, p, False, False, f"tie at precision {p}"))
            out.append(fmt(-x, D, ":", p, False, False, f"negative tie at precision {p}"))
        if len(seen_precisions) == 7:
            break
    return out


def angle_formatting_section() -> list[dict]:
    out = []
    # 0, -0, and negative angles under one degree
    out.append(fmt(0.0, D, None, None, False, False, "zero"))
    out.append(fmt(0.0, D, None, None, True, True, "zero, signed and padded"))
    out.append(fmt(0.0, H, ":", 2, False, True, "zero in hours"))
    out.append(fmt(-0.0, D, None, None, False, False, "negative zero"))
    out.append(fmt(-0.0, H, None, 0, True, False, "negative zero in hours, signed"))
    out.append(fmt(-0.5, D, None, None, False, False, "negative, under one degree"))
    out.append(fmt(-0.5, D, None, None, False, True, "negative, under one degree, padded"))
    out.append(fmt(-0.5, D, ":", 1, False, False, "negative, under one degree, colons"))
    out.append(fmt(-0.5, H, None, None, False, False, "negative, under one degree, in hours"))
    out.append(fmt(-0.0000001, D, None, None, False, False, "-1e-7 deg"))
    out.append(fmt(-0.0000001, D, None, 2, False, False, "-1e-7 deg, rounds to zero"))
    out.append(fmt(-0.0000001, D, " ", 6, True, True, "-1e-7 deg, padded, signed"))
    out.append(fmt(-0.0000001, H, ":", 0, False, False, "-1e-7 deg in hours"))
    # Rounding up across every field
    out.append(fmt(359.9999999, D, None, 2, False, False, "359.9999999 rounds up to 360"))
    out.append(fmt(359.9999999, D, ":", 4, False, True, "359.9999999 at precision 4"))
    out.append(fmt(359.9999999, D, None, None, False, False, "359.9999999, default precision"))
    hms = (23.0 + 59.0 / 60.0 + 59.9999 / 3600.0) * 15.0
    out.append(fmt(hms, H, None, 2, False, False, "23h59m59.9999s rounds up to 24h"))
    out.append(fmt(hms, H, ":", 3, False, True, "23h59m59.9999s at precision 3"))
    out.append(fmt(hms, H, None, 4, False, False, "23h59m59.9999s at precision 4"))
    out.append(fmt(hms, H, None, None, False, False, "23h59m59.9999s, default precision"))
    out.append(fmt(10.99999999999, D, None, 0, False, False, "seconds round up into minutes"))
    out.append(fmt(-10.99999999999, D, None, 0, False, True, "negative, rounds up"))
    out.append(fmt(10.5, D, None, None, False, False, "exact half degree"))
    out.append(fmt(180.0, H, None, None, False, False, "180 deg in hours"))
    out.append(fmt(180.0, H, None, 6, False, False, "180 deg in hours at precision 6"))
    out.append(fmt(720.5, D, None, None, False, False, "beyond 360, not wrapped"))
    out.append(fmt(-187.69, H, " ", None, True, True, "negative hours, padded"))
    out.append(fmt(5.0 + 5.0 / 60.0 + 5.5 / 3600.0, D, None, None, False, True, "5d05m05.5s"))
    # Separators longer than a character, given as a tuple: the website writes positions so
    out.append(fmt(217.39232147200883, H, ("h ", "m ", "s"), 2, False, True, "hours, spaced"))
    out.append(fmt(hms, H, ("h ", "m ", "s"), 2, False, True, "hours, spaced, rounds up to 24h"))
    out.append(fmt(-62.67607511676666, D, ("° ", "′ ", "″"), 1, True, True, "degrees with marks, signed"))
    out.append(fmt(-0.01, D, ("° ", "′ ", "″"), 1, True, True, "marks, negative under one degree"))
    out.append(fmt(1.5, D, ("d", "m"), 1, False, False, "two separators"))
    out += tie_cases()
    # Random angles and options
    rng = random.Random(SEED + 3)
    for _ in range(RANDOM_FORMATS):
        x = -360.0 + 720.0 * rng.random()
        out.append(
            fmt(
                x,
                pick(rng, [D, H]),
                pick(rng, [None, ":", " "]),
                pick(rng, [None, 0, 1, 2, 3, 4, 5, 6]),
                pick(rng, [False, True]),
                pick(rng, [False, True]),
                "random",
            )
        )
    return out


# ---------------------------------------------------------------------------------------------


def equinox_meta() -> dict:
    out = {}
    for eq in sorted(set(FK5_EQUINOXES) | set(ECLIPTIC_EQUINOXES)):
        jd1, jd2 = get_jd12(Time(eq), "tt")
        out[eq] = {"jd1_tt": float(jd1), "jd2_tt": float(jd2)}
    return out


def main() -> None:
    transforms, galactic_gap_mas = transforms_section()
    ngp = Galactic._ngp_J2000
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
            "units": (
                "Angles in degrees. Longitudes are Astropy's Longitude, wrapped to [0, 360) "
                "by Angle.wrap_at (subtract floor((x - 0) / 360) * 360, then fix a result "
                "that rounding left at 360 or below 0). Latitudes in [-90, 90]."
            ),
            "transforms": {
                "method": (
                    "SkyCoord(ra, dec, frame='icrs') transformed to each frame, all points in "
                    "one array. Every step of Astropy's path is a matrix applied as "
                    "erfa.s2c, erfa.rxp, erfa.c2s on the unit sphere, then the longitude "
                    "wrapped: ICRS -> FK5(J2000) -> Galactic -> Supergalactic are separate "
                    "steps, not one composed matrix, so a composed matrix differs in the last "
                    "bits: rebuilt as one matrix from erfa.rx/ry/rz, bp06 and ecm06, every "
                    "frame here agreed within 1e-13 deg on the sky. Compare with a tolerance "
                    "of about 1e-12 deg."
                ),
                "icrs_to_fk5": (
                    "Astropy's USNO Circular 179 frame bias: R = Rx(-eta0) Ry(xi0) Rz(da0) "
                    "with eta0 = -19.9 mas, xi0 = 9.1 mas, da0 = -22.9 mas (astropy "
                    "rotation_matrix, a frame rotation as erfa.rx/ry/rz), then FK5 precession "
                    "from J2000 to the equinox."
                ),
                "fk5_precession": (
                    "rp(to) @ rp(from)^T, where rp is the second matrix erfa.bp06 returns "
                    "(precession without frame bias), at each equinox's TT Julian date "
                    "(equinoxes, below)."
                ),
                "galactic": {
                    "definition": (
                        "Astropy's: from FK5 J2000 by Rz(180 - lon0) Ry(90 - ngp.dec) "
                        "Rz(ngp.ra), angles in degrees through astropy rotation_matrix."
                    ),
                    "ngp_fk5_j2000_ra": float(ngp.ra.deg),
                    "ngp_fk5_j2000_dec": float(ngp.dec.deg),
                    "lon0_j2000": float(Galactic._lon0_J2000.deg),
                },
                "galactic_erfa": (
                    "erfa.icrs2g(radians(ra), radians(dec)) in degrees: ERFA's Galactic, "
                    "defined from Hipparcos (ICRS) directly, not through FK5. Radians are "
                    "deg * (pi / 180) and back deg = rad * (180 / pi); l is ERFA's eraAnp "
                    "range [0, 2 pi) converted, not rewrapped."
                ),
                "galactic_vs_erfa_max_mas": galactic_gap_mas,
                "supergalactic": (
                    "Astropy's: from Galactic by Rz(90) Ry(90 - 6.32) Rz(47.37), the north "
                    "supergalactic pole at l = 47.37, b = 6.32 deg (de Vaucouleurs)."
                ),
                "barycentricmeanecliptic": (
                    "erfa.ecm06 at the equinox's TT Julian date: ICRS to the mean ecliptic "
                    "and equinox of date (IAU 2006 precession with frame bias). Directions "
                    "only, so no barycentric offset applies."
                ),
                "equinoxes": equinox_meta(),
                "inverse_transforms": (
                    "Directions given in a frame (Galactic, FK5 J1975, ecliptic J2050), "
                    "transformed back to ICRS by Astropy."
                ),
            },
            "separations": (
                "SkyCoord.separation (Vincenty: atan2(hypot(cos b2 sin dl, cos b1 sin b2 - "
                "sin b1 cos b2 cos dl), sin b1 sin b2 + cos b1 cos b2 cos dl)) and "
                "SkyCoord.position_angle (atan2(sin dl cos b2, sin b2 cos b1 - cos b2 sin b1 "
                "cos dl), wrapped to [0, 360)), in degrees. Identical points give a position "
                "angle of atan2(0, 0) = 0; at antipodes and poles it is whatever rounding "
                "gives. Pairs at a set separation were made by "
                "SkyCoord.directional_offset_by."
            ),
            "angle_parsing": (
                "Angle(string, unit) with unit None, u.deg or u.hourangle. value is the "
                "Angle's value in its own unit (angle_unit: the unit found in the string, "
                "else the hint; converted to the hint when both are given). deg is "
                "Angle.to_value(u.deg): Astropy's hourangle to deg factor is "
                "14.999999999999998 (via radians), not 15, so '12h' is 179.99999999999997 "
                "deg. Sexagesimal fields combine as copysign(abs(f1) + f2 / 60 + f3 / 3600, "
                "f1), f1 carrying the sign, so '-0:30:00' is -0.5. warnings lists Astropy's "
                "warnings (a field of exactly 60, an hour of 24). Refused strings have "
                "refused: true and Astropy's error."
            ),
            "angle_formatting": (
                "Angle(deg, u.deg).to_string(unit, sep, precision, alwayssign, pad). sep "
                "null means not passed (Astropy's 'fromunit': d m s, or h m s). precision "
                "null means not passed: seconds to 8 decimals, trailing zeros and point "
                "stripped. value is the angle in the unit formatted (deg * "
                "0.06666666666666668 for hours, Astropy's factor). Seconds that round "
                "(Python round, half to even) to 60 carry into minutes, and minutes of 60 into "
                "degrees or hours, never wrapping 360 or 24. The leading field is padded to "
                "2 digits (3 with a minus sign) only with pad; minutes always 2 digits; "
                "seconds' integer part always 2. alwayssign adds '+' unless the string "
                "starts with '-'. A negative angle under one unit, -0.0 included, keeps its "
                "minus sign. Digits are Python's f-format: correctly rounded, exact ties to "
                "even (JavaScript's toFixed rounds ties up), as the 'tie at precision' cases "
                "show."
            ),
        },
        "transforms": transforms,
        "inverse_transforms": inverse_section(),
        "separations": separations_section(),
        "angle_parsing": angle_parsing_section(),
        "angle_formatting": angle_formatting_section(),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(fixture, f, indent=1, allow_nan=False)
        f.write("\n")
    counts = {k: len(v) for k, v in fixture.items() if k != "meta"}
    print(f"Wrote {OUT}: {counts}")
    print(f"Astropy's Galactic vs erfa.icrs2g, largest gap: {galactic_gap_mas!r} mas")


if __name__ == "__main__":
    main()
