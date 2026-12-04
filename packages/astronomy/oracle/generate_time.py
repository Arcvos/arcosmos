"""Write test fixtures for the astronomy package's Time, computed by Astropy.

Run from the repo root:

    uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate_time.py

Random instants are drawn from seeded generators (Python's `random.Random`, only `.random()`),
so the fixture is the same on every run. Every number is written as Python's repr gives it:
nothing is rounded. Astropy holds a time as two doubles, jd1 and jd2, in its own scale; every
result gives both, read from `t._time.jd1` and `t._time.jd2`.

The run is offline: no IERS table is opened (no case involves UT1 or a location), downloads
and internet access are switched off before Astropy reads anything, and the leap-second table
is the one built into ERFA. The meta block records it.
"""

from __future__ import annotations

import calendar
import datetime
import json
import platform
import random
import re
import warnings
from pathlib import Path

import astropy
import astropy_iers_data
import erfa
import numpy as np
from astropy.utils import iers
from astropy.utils.data import conf as data_conf

# Offline before anything reads a table.
iers.conf.auto_download = False
data_conf.allow_internet = False

from astropy.time import Time, TimeDelta  # noqa: E402
from astropy.time import conf as time_conf  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "test" / "fixtures" / "astropy-time.json"
COMMAND = (
    "uv run --project packages/astronomy/oracle python "
    "packages/astronomy/oracle/generate_time.py"
)
SEED = 20261202

SCALES = ["utc", "tai", "tt", "tdb", "tcg", "tcb"]
DELTA_SCALES = ("tai", "tt", "tcg", "tdb", "tcb")  # astropy's TIME_DELTA_SCALES, less ut1, local
PRECISIONS = range(10)

RANDOM_SCALE_CASES = 16
RANDOM_FORMAT_CASES = 30
RANDOM_ADDS = 24
RANDOM_DIFFERENCES = 4


def pick(rng: random.Random, seq: list):
    """A seeded choice that uses only `.random()`, whose stream Python keeps stable."""
    return seq[int(rng.random() * len(seq))]


def inp(fmt: str, value, scale: str | None) -> dict:
    """An input as the fixture writes it: value is a string, a number or [val1, val2]."""
    return {"format": fmt, "value": value, "scale": scale}


def cal_jd(y: int, m: int, d: int) -> float:
    """The JD of 0h on a Gregorian date, by erfa.cal2jd (exact: 2400000.5 plus a whole MJD)."""
    jd1, jd2 = erfa.cal2jd(y, m, d)
    return float(jd1 + jd2)


def make(i: dict) -> Time:
    v = i["value"]
    if isinstance(v, list):
        return Time(v[0], v[1], format=i["format"], scale=i["scale"])
    return Time(v, format=i["format"], scale=i["scale"])


def jds(t) -> dict:
    return {"jd1": float(t._time.jd1), "jd2": float(t._time.jd2)}


def at_precision(t: Time, fmt: str, p: int) -> str:
    c = t.replicate()
    c.precision = p
    return str(getattr(c, fmt))


def captured(fn):
    """Run fn, returning its result and the distinct warnings it raised, in order."""
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        result = fn()
    seen: list[str] = []
    for w in caught:
        m = f"{w.category.__name__}: {w.message}"
        if m not in seen:
            seen.append(m)
    return result, seen


def with_warnings(entry: dict, msgs: list[str]) -> dict:
    if msgs:
        entry["warned"] = True
        entry["warnings"] = msgs
    return entry


# ---------------------------------------------------------------------------------------------
# Random values


def random_calendar(rng: random.Random, y0: int = 1960, y1: int = 2100,
                    digits: int | None = None) -> tuple[str, str]:
    """A random date and time, as an iso and an isot string with 0 to 9 fractional digits."""
    y = y0 + int(rng.random() * (y1 - y0 + 1))
    mo = 1 + int(rng.random() * 12)
    d = 1 + int(rng.random() * calendar.monthrange(y, mo)[1])
    h = int(rng.random() * 24)
    mi = int(rng.random() * 60)
    s = int(rng.random() * 60)
    n = digits if digits is not None else int(rng.random() * 10)
    frac = "".join(str(int(rng.random() * 10)) for _ in range(n))
    tail = f".{frac}" if n else ""
    date = f"{y:04d}-{mo:02d}-{d:02d}"
    clock = f"{h:02d}:{mi:02d}:{s:02d}{tail}"
    return f"{date} {clock}", f"{date}T{clock}"


def random_value(rng: random.Random, fmt: str):
    """A random value from 1960 to 2100 in a format (jd2 is the two-part jd)."""
    r = rng.random()
    if fmt == "iso":
        return random_calendar(rng)[0]
    if fmt == "isot":
        return random_calendar(rng)[1]
    if fmt == "jd":
        return 2436934.5 + r * (2488069.5 - 2436934.5)
    if fmt == "jd2":
        day = float(2436935 + int(r * (2488069 - 2436935)))
        return [day, rng.random() - 0.5]
    if fmt == "mjd":
        return 36934.0 + r * (88069.0 - 36934.0)
    if fmt in ("jyear", "byear"):
        return 1960.0 + r * 140.0
    if fmt == "unix":
        return -315619200.0 + r * (4102444800.0 + 315619200.0)
    raise ValueError(fmt)


def as_input(fmt: str, value, scale: str) -> dict:
    return inp("jd" if fmt == "jd2" else fmt, value, scale)


# ---------------------------------------------------------------------------------------------
# Scales


def scale_inputs() -> list[tuple[str, dict]]:
    cases: list[tuple[str, dict]] = []
    # Every decade, UTC midnight on January 1.
    for y in range(1960, 2101, 10):
        cases.append((f"decade {y}", inp("iso", f"{y}-01-01 00:00:00", "utc")))
    # Before UTC: ERFA takes TAI - UTC as 0.
    cases.append(("before UTC began", inp("iso", "1959-12-31 12:00:00", "utc")))
    # 1961-1972: TAI - UTC a fraction of a second, drifting, with steps.
    for label, s in [
        ("drifting UTC, its first instant", "1960-01-01 00:00:00"),
        ("drifting UTC, 1961-01-01 (new rate)", "1961-01-01 00:00:00"),
        ("drifting UTC, before the -0.05 s step of 1961-08-01", "1961-07-31 23:59:59.9"),
        ("drifting UTC, after the -0.05 s step", "1961-08-01 00:00:00"),
        ("drifting UTC, before the 0.1 s step of 1963-11-01", "1963-10-31 23:59:59.95"),
        ("drifting UTC, 1964-06-15", "1964-06-15 12:34:56.789"),
        ("drifting UTC, after the -0.1 s step of 1968-02-01", "1968-02-01 00:00:00"),
        ("drifting UTC, Apollo 11 landing", "1969-07-20 20:17:40"),
        ("drifting UTC, its last second", "1971-12-31 23:59:59.5"),
        ("integral UTC, its first instant (a 0.107758 s step)", "1972-01-01 00:00:00"),
    ]:
        cases.append((label, inp("iso", s, "utc")))
    cases.append(("drifting UTC, from a TT JD", inp("jd", 2440000.5, "tt")))
    cases.append(("drifting UTC, from TAI", inp("isot", "1966-03-01T00:00:04.3", "tai")))
    # Leap seconds.
    for label, s in [
        ("before the 1972-06-30 leap second", "1972-06-30 23:59:59"),
        ("the 1972-06-30 leap second", "1972-06-30 23:59:60"),
        ("inside the 1972-06-30 leap second", "1972-06-30 23:59:60.5"),
        ("after the 1972-06-30 leap second", "1972-07-01 00:00:00"),
        ("the 1998-12-31 leap second", "1998-12-31 23:59:60"),
        ("start of the 2016-12-31 leap-second day", "2016-12-31 00:00:00"),
        ("noon on the 2016-12-31 leap-second day", "2016-12-31 12:00:00"),
        ("before the 2016-12-31 leap second", "2016-12-31 23:59:59"),
        ("half a second before the 2016-12-31 leap second", "2016-12-31 23:59:59.5"),
        ("the 2016-12-31 leap second", "2016-12-31 23:59:60"),
        ("inside the 2016-12-31 leap second", "2016-12-31 23:59:60.5"),
        ("end of the 2016-12-31 leap second", "2016-12-31 23:59:60.999999"),
        ("after the 2016-12-31 leap second", "2017-01-01 00:00:00"),
        ("half a second after the 2016-12-31 leap second", "2017-01-01 00:00:00.5"),
    ]:
        cases.append((label, inp("iso", s, "utc")))
    cases.append(("TAI inside the 2016-12-31 leap second",
                  inp("isot", "2017-01-01T00:00:36.5", "tai")))
    cases.append(("TT at the start of the 2016-12-31 leap second",
                  inp("isot", "2017-01-01T00:01:08.184", "tt")))
    # J2000.0.
    cases += [
        ("J2000.0 as a string", inp("jyear_str", "J2000", "tt")),
        ("J2000.0 as a TT JD", inp("jd", 2451545.0, "tt")),
        ("J2000.0 as TT iso", inp("isot", "2000-01-01T12:00:00", "tt")),
        ("J2000.0 as a Julian year", inp("jyear", 2000.0, "tt")),
        ("JD 2451545.0 in TDB", inp("jd", 2451545.0, "tdb")),
        ("JD 2451545.0 in TCB", inp("jd", 2451545.0, "tcb")),
        ("JD 2451545.0 in TCG", inp("jd", 2451545.0, "tcg")),
        ("2000-01-01 12:00:00 UTC (not J2000.0)", inp("iso", "2000-01-01 12:00:00", "utc")),
        ("TCG equals TT at 1977-01-01 00:00:32.184 TT (TCB differs by TDB0 and TDB - TT)",
         inp("isot", "1977-01-01T00:00:32.184", "tt")),
    ]
    # Two-part JDs that day_frac must normalize.
    cases += [
        ("two-part JD, MJD-style split", inp("jd", [2400000.5, 51544.123456789], "tt")),
        ("two-part JD, fraction above 1", inp("jd", [2451545.0, 1.75], "utc")),
        ("two-part JD, negative fraction", inp("jd", [2451545.0, -0.7], "tdb")),
        ("two-part JD, both halves fractional", inp("jd", [2451544.75, 0.25000000001], "tai")),
    ]
    # Every format in every scale, at a seeded random instant.
    rng = random.Random(SEED)
    for scale in SCALES:
        for fmt in ["iso", "isot", "jd", "jd2", "mjd", "jyear", "byear", "unix"]:
            value = random_value(rng, fmt)
            name = "two-part jd" if fmt == "jd2" else fmt
            cases.append((f"{name} in {scale}", as_input(fmt, value, scale)))
    # Seeded random instants in random formats and scales.
    for _ in range(RANDOM_SCALE_CASES):
        fmt = pick(rng, ["iso", "isot", "jd", "jd2", "mjd", "jyear", "byear", "unix"])
        scale = pick(rng, SCALES)
        cases.append(("random", as_input(fmt, random_value(rng, fmt), scale)))
    return cases


def scales_section() -> list[dict]:
    out = []
    for label, i in scale_inputs():
        def run(i=i):
            t = make(i)
            entry: dict = {"label": label, "input": i}
            for s in SCALES:
                ts = getattr(t, s)
                entry[s] = {**jds(ts), "iso": at_precision(ts, "iso", 9)}
            return entry
        entry, msgs = captured(run)
        out.append(with_warnings(entry, msgs))
    return out


# ---------------------------------------------------------------------------------------------
# Formats


def format_inputs() -> list[tuple[str, dict]]:
    cases: list[tuple[str, dict]] = [
        # Rounding that carries.
        ("23:59:59.9999999 on an ordinary day", inp("iso", "2000-06-15 23:59:59.9999999", "utc")),
        ("23:59:59.9999999 before a leap second",
         inp("iso", "2016-12-31 23:59:59.9999999", "utc")),
        ("23:59:60.9999999 in a leap second", inp("iso", "2016-12-31 23:59:60.9999999", "utc")),
        ("23:59:60.4 in a leap second", inp("iso", "2016-12-31 23:59:60.4", "utc")),
        ("23:59:60.5 in a leap second", inp("iso", "2016-12-31 23:59:60.5", "utc")),
        ("23:59:60.5 in the 1972-06-30 leap second",
         inp("iso", "1972-06-30 23:59:60.5", "utc")),
        ("12:59:59.9995", inp("iso", "2000-01-01 12:59:59.9995", "utc")),
        ("12:59:59.9995 in TT", inp("iso", "2010-05-05 12:59:59.9995", "tt")),
        ("12:59:59.49999", inp("iso", "2000-01-01 12:59:59.49999", "utc")),
        ("Dec 31 rolling into the next year", inp("iso", "1999-12-31 23:59:59.9999999", "utc")),
        ("Dec 31 rolling into the next year, TT", inp("isot", "2020-12-31T23:59:59.99996", "tt")),
        ("Dec 31 rolling into the next year, TDB", inp("isot", "2049-12-31T23:59:59.5", "tdb")),
        ("Dec 31 in a leap year rolling over", inp("iso", "2024-12-31 23:59:59.95", "utc")),
        ("Feb 28 rolling into Feb 29", inp("iso", "2024-02-28 23:59:59.99", "utc")),
        ("Feb 28 rolling into Mar 1", inp("iso", "2023-02-28 23:59:59.99", "utc")),
        ("half a nanosecond", inp("isot", "2000-01-01T00:00:00.0000000005", "tt")),
        ("one nanosecond before midnight", inp("isot", "2000-01-01T23:59:59.999999999", "tai")),
        # Midnight and noon: jd2 of +0.5, -0.5 and 0.
        ("midnight, jd1 rounded down (even)", inp("iso", "2000-01-01 00:00:00", "utc")),
        ("midnight, jd1 rounded up (even)", inp("iso", "2000-01-02 00:00:00", "utc")),
        ("noon", inp("iso", "2000-01-01 12:00:00", "tt")),
        # Epochs, exact ties in jyear_str's digits.
        ("J2000.0", inp("jyear_str", "J2000", "tt")),
        ("J2000.5: a tie at precision 0", inp("jyear_str", "J2000.5", "tt")),
        ("J2001.5: a tie at precision 0", inp("jyear_str", "J2001.5", "tt")),
        ("J2000.25: a tie at precision 1", inp("jyear_str", "J2000.25", "tt")),
        ("J2000.125: a tie at precision 2", inp("jyear_str", "J2000.125", "tt")),
        ("B1950.0", inp("byear_str", "B1950", "tt")),
        ("B1900.0", inp("byear", 1900.0, "tt")),
        ("B1875.0 (the constellation boundaries' equinox)", inp("byear", 1875.0, "tt")),
        ("J2000 in UTC", inp("jyear_str", "J2000", "utc")),
        # Unix time, in UTC and other scales.
        ("unix epoch", inp("unix", 0.0, "utc")),
        ("unix epoch as iso", inp("iso", "1970-01-01 00:00:00", "utc")),
        ("unix 1e9", inp("unix", 1e9, "utc")),
        ("unix, negative", inp("unix", -1e8, "utc")),
        ("unix through the 2016 leap second: 23:59:60", inp("iso", "2016-12-31 23:59:60", "utc")),
        ("unix through the 2016 leap second: 23:59:60.5",
         inp("iso", "2016-12-31 23:59:60.5", "utc")),
        ("unix through the 2016 leap second: noon before",
         inp("iso", "2016-12-31 12:00:00", "utc")),
        ("unix through the 2016 leap second: after",
         inp("iso", "2017-01-01 00:00:00", "utc")),
        ("unix of a TT time", inp("isot", "2017-01-01T00:00:00", "tt")),
        ("unix of a TDB time", inp("jd", 2459000.5, "tdb")),
        ("unix of a TCB time", inp("mjd", 60000.25, "tcb")),
        ("unix input in TT (read as UTC unix)", inp("unix", 1483228800.0, "tt")),
        # Years without four digits, from JDs.
        ("year 500 in TT", inp("jd", cal_jd(500, 5, 31) + 0.75, "tt")),
        ("year 99 in TT", inp("jd", cal_jd(99, 6, 15) + 0.5, "tt")),
        ("year 1000 in TT, midnight", inp("jd", cal_jd(1000, 1, 1), "tt")),
        ("year 2100, dubious in UTC", inp("iso", "2100-12-31 23:59:59.999", "utc")),
        ("1960, start of UTC", inp("iso", "1960-01-01 00:00:00.0005", "utc")),
        # Each scale.
        ("TAI", inp("isot", "2010-07-04T18:30:15.123456789", "tai")),
        ("TCG", inp("isot", "2010-07-04T18:30:15.123456789", "tcg")),
        ("TCB", inp("isot", "2010-07-04T18:30:15.123456789", "tcb")),
        ("TDB", inp("isot", "2010-07-04T18:30:15.123456789", "tdb")),
    ]
    rng = random.Random(SEED + 1)
    for _ in range(RANDOM_FORMAT_CASES):
        fmt = pick(rng, ["iso", "isot", "jd", "jd2", "mjd", "jyear", "byear", "unix"])
        scale = pick(rng, SCALES)
        cases.append(("random", as_input(fmt, random_value(rng, fmt), scale)))
    return cases


def formats_section() -> list[dict]:
    out = []
    for label, i in format_inputs():
        def run(i=i):
            t = make(i)
            return {
                "label": label,
                "input": i,
                "scale": t.scale,
                **jds(t),
                "jd": float(t.jd),
                "mjd": float(t.mjd),
                "jyear": float(t.jyear),
                "byear": float(t.byear),
                "unix": float(t.unix),
                "jyear_str": [at_precision(t, "jyear_str", p) for p in PRECISIONS],
                "byear_str": [at_precision(t, "byear_str", p) for p in PRECISIONS],
                "iso": [at_precision(t, "iso", p) for p in PRECISIONS],
                "isot": [at_precision(t, "isot", p) for p in PRECISIONS],
            }
        entry, msgs = captured(run)
        out.append(with_warnings(entry, msgs))
    return out


# ---------------------------------------------------------------------------------------------
# Parsing

# (string, scale passed or None). Each string is read without a scale and with one.
PARSE = [
    ("2000-01-01", "tt"),
    ("2000-01-01 12:00", "tai"),
    ("2000-01-01 12:00:00", "tdb"),
    ("2000-01-01T12:00:00.123456789", "tcb"),
    ("2000-01-01 12:00:00.1", "tt"),
    ("2000-01-01T12:00:00.", "tt"),
    ("2000-01-01T12:00:00.123456789123", "tt"),
    ("1999-12-31T23:59:59.9999999999", "tt"),
    ("2000-01-01 12:00:59.9999999999", "tt"),
    ("2016-12-31 23:59:60.5", "tai"),
    ("2016-12-31 23:59:60", "tt"),
    ("2016-12-31 23:59:60.999999999", "utc"),
    ("1972-06-30 23:59:60", "tt"),
    ("2016-12-31 23:59:61", "utc"),
    ("2000-01-01 23:59:60", "tt"),
    ("2015-12-31 23:59:60", "utc"),
    ("2000-01-01 23:59:61", "utc"),
    ("2000-01-01 23:59:99", "utc"),
    ("2000-01-01 12:00:75", "utc"),
    ("J2000", "utc"),
    ("J2000.5", "tdb"),
    ("J2000.0", "tt"),
    ("j2000", "tt"),
    ("J 2000", "tt"),
    ("J2000.0 ", "tt"),
    ("J2000.", "tt"),
    ("J.5", "tt"),
    ("J-1000", "tt"),
    ("J1e3", "tt"),
    ("B1950", "utc"),
    ("B1950.0", "tt"),
    ("b1950", "tt"),
    ("B1950.0000000001", "tt"),
    ("2000-01-01T12:00:00Z", "tt"),
    ("2000-01-01 12:00:00Z", "utc"),
    ("2000-01-01T12:00:00.5Z", "utc"),
    ("2000-01-01T12:00Z", "utc"),
    ("2000-01-01Z", "utc"),
    ("2000-01-01T12:00:00(UTC)", "tt"),
    ("2000-01-01T12:00:00(TAI)", "tai"),
    ("2000-01-01T12:00:00.000(TT)", "tt"),
    ("+02000-01-01T00:00:00", "tt"),
    ("2000:001", "tt"),
    ("2000:001:12:00:00", "tt"),
    ("2000:060:12:00:00.5", "tt"),
    ("2000-1-1", "tt"),
    ("2000-1-01", "tt"),
    ("2000-01-1 1:2:3", "tt"),
    ("2000-01-01 12:00:5", "tt"),
    ("2000-01-01 12:5:00", "tt"),
    ("2000-02-29", "tt"),
    ("0000-01-01", "tt"),
    ("9999-12-31", "tt"),
    ("1959-01-01", "tt"),
    # Refused.
    ("2000-13-01", None),
    ("2000-02-30", None),
    ("2001-02-29", None),
    ("1900-02-29", None),
    ("2000-01-01 24:00:00", None),
    ("2000-01-01 23:60:00", None),
    ("2000/01/01", None),
    ("01-01-2000", None),
    ("2000", None),
    ("2000-01-01T12", None),
    ("2000-01-01t12:00:00", None),
    ("2000-01-01T12:00:00,5", None),
    ("2000-01-01T12:00:00+00:00", None),
    ("2000-01-01T12:00:00-05:00", None),
    ("2000-01-01T12:00:00 UTC", None),
    (" 2000-01-01", None),
    ("10000-01-01", None),
    ("J", None),
    ("2451545.0", None),
    ("yesterday", None),
    ("now", None),
    ("", None),
]


def parse_one(s: str, scale: str | None) -> dict:
    entry: dict = {"string": s, "scale_given": scale}

    def run():
        try:
            t = Time(s, scale=scale)
        except Exception as e:  # noqa: BLE001 - every refusal is recorded
            message = str(e).replace("\r\n", "\n")
            entry["refused"] = True
            entry["error"] = type(e).__name__
            entry["message"] = message
            reasons = dict(re.findall(r"^- '([a-z_0-9]+)': (.*)$", message, re.M))
            if reasons:
                entry["reasons"] = reasons
            return entry
        entry["format"] = t.format
        entry["scale"] = t.scale
        entry.update(jds(t))
        entry["isot"] = at_precision(t, "isot", 9)
        return entry

    entry, msgs = captured(run)
    return with_warnings(entry, msgs)


def parsing_section() -> list[dict]:
    out = []
    for s, scale in PARSE:
        out.append(parse_one(s, None))
        if scale is not None:
            out.append(parse_one(s, scale))
    # A scale with a string Astropy otherwise refuses, to show the refusal doesn't depend on it.
    out.append(parse_one("2000-02-30", "tt"))
    out.append(parse_one("2000-01-01T12:00:00+00:00", "utc"))
    return out


# ---------------------------------------------------------------------------------------------
# Arithmetic


def add_cases() -> list[tuple[str, dict, str, float]]:
    j2000_tt = inp("jd", 2451545.0, "tt")
    cases: list[tuple[str, dict, str, float]] = [
        ("UTC across a leap second: +1 s reaches it",
         inp("iso", "2016-12-31 23:59:59", "utc"), "+", 1.0),
        ("UTC across a leap second: +2 s passes it",
         inp("iso", "2016-12-31 23:59:59", "utc"), "+", 2.0),
        ("UTC inside a leap second: +0.5 s ends it",
         inp("iso", "2016-12-31 23:59:60.5", "utc"), "+", 0.5),
        ("UTC inside a leap second: +0.25 s",
         inp("iso", "2016-12-31 23:59:60.5", "utc"), "+", 0.25),
        ("UTC after a leap second: -1 s reaches it",
         inp("iso", "2017-01-01 00:00:00", "utc"), "-", 1.0),
        ("UTC after a leap second: -2 s passes it",
         inp("iso", "2017-01-01 00:00:00", "utc"), "-", 2.0),
        ("UTC: a day of SI seconds from the start of a leap-second day",
         inp("iso", "2016-12-31 00:00:00", "utc"), "+", 86400.0),
        ("UTC: a day of SI seconds across a leap second",
         inp("iso", "2016-12-31 12:00:00", "utc"), "+", 86400.0),
        ("UTC: 86401 s from the start of a leap-second day",
         inp("iso", "2016-12-31 00:00:00", "utc"), "+", 86401.0),
        ("UTC across the 1972-06-30 leap second",
         inp("iso", "1972-06-30 23:59:59.5", "utc"), "+", 1.0),
        ("UTC across the 1972-06-30 leap second, backwards",
         inp("iso", "1972-07-01 00:00:00.5", "utc"), "-", 1.5),
        ("UTC across the 1972-01-01 step",
         inp("iso", "1971-12-31 23:59:59", "utc"), "+", 1.0),
        ("UTC across the -0.1 s step of 1968-02-01",
         inp("iso", "1968-01-31 23:59:59.85", "utc"), "+", 0.1),
        ("UTC: a year of SI seconds over a leap second",
         inp("iso", "2016-06-01 00:00:00", "utc"), "+", 31536000.0),
        ("UTC + 1e9 s", inp("iso", "2000-01-01 12:00:00", "utc"), "+", 1e9),
        ("UTC - 1e9 s", inp("iso", "2000-01-01 12:00:00", "utc"), "-", 1e9),
        ("UTC + 1e-9 s", inp("iso", "2000-01-01 12:00:00", "utc"), "+", 1e-9),
        ("UTC - 1e-9 s", inp("iso", "2000-01-01 12:00:00", "utc"), "-", 1e-9),
        ("UTC + 1e-9 s in a leap second",
         inp("iso", "2016-12-31 23:59:60.999999999", "utc"), "+", 1e-9),
        ("TT + 1e9 s", j2000_tt, "+", 1e9),
        ("TT - 1e9 s", j2000_tt, "-", 1e9),
        ("TT + -1e9 s", j2000_tt, "+", -1e9),
        ("TT + 1e-9 s", j2000_tt, "+", 1e-9),
        ("TT - 1e-9 s", j2000_tt, "-", 1e-9),
        ("TT + 0 s", j2000_tt, "+", 0.0),
        ("TT + half a day", j2000_tt, "+", 43200.0),
        ("TT + a Julian year", j2000_tt, "+", 31557600.0),
        ("TT + a Julian century", j2000_tt, "+", 3155760000.0),
        ("TT at midnight - half a day", inp("iso", "2000-01-01 00:00:00", "tt"), "-", 43200.0),
        ("TT + 0.1 s", inp("isot", "2010-01-01T00:00:00", "tt"), "+", 0.1),
        ("TAI across a UTC leap second (none in TAI)",
         inp("isot", "2017-01-01T00:00:35", "tai"), "+", 2.0),
        ("TAI + 1e9 s", inp("jd", 2451545.0, "tai"), "+", 1e9),
        ("TDB + 1e9 s", inp("jd", 2451545.0, "tdb"), "+", 1e9),
        ("TDB - 1e-9 s", inp("jd", 2451545.0, "tdb"), "-", 1e-9),
        ("TDB + a day", inp("isot", "2024-03-20T03:06:00", "tdb"), "+", 86400.0),
        ("TCB + 1e9 s", inp("jd", 2451545.0, "tcb"), "+", 1e9),
        ("TCB - a Julian year", inp("isot", "2030-01-01T00:00:00", "tcb"), "-", 31557600.0),
        ("TCB + 1e-9 s", inp("jd", 2451545.0, "tcb"), "+", 1e-9),
        ("TCG + 1e9 s", inp("jd", 2451545.0, "tcg"), "+", 1e9),
        ("TCG - 1 s", inp("isot", "1977-01-01T00:00:32.184", "tcg"), "-", 1.0),
    ]
    rng = random.Random(SEED + 2)
    for _ in range(RANDOM_ADDS):
        scale = pick(rng, SCALES)
        fmt = pick(rng, ["isot", "jd", "mjd"])
        value = random_value(rng, fmt)
        op = pick(rng, ["+", "-"])
        sec = (1.0 if rng.random() < 0.5 else -1.0) * 10.0 ** (-9.0 + 18.0 * rng.random())
        cases.append(("random", inp(fmt, value, scale), op, sec))
    return cases


def arithmetic_section() -> list[dict]:
    out = []
    for label, i, op, sec in add_cases():
        def run(i=i, op=op, sec=sec):
            t = make(i)
            dt = TimeDelta(sec, format="sec")
            r = t + dt if op == "+" else t - dt
            return {
                "label": label,
                "time": i,
                "op": op,
                "sec": float(sec),
                "delta": jds(dt),
                "time_jd": jds(t),
                "computed_in": t.scale if t.scale in DELTA_SCALES else "tai",
                "result": {"scale": r.scale, **jds(r), "iso": at_precision(r, "iso", 9)},
            }
        entry, msgs = captured(run)
        out.append(with_warnings(entry, msgs))
    return out


def difference_cases() -> list[tuple[str, dict, dict]]:
    """(label, t2, t1): the difference is t2 - t1."""
    same = "2000-01-01 12:00:00"
    cases: list[tuple[str, dict, dict]] = [
        ("UTC across a leap second: 2 s",
         inp("iso", "2017-01-01 00:00:00", "utc"), inp("iso", "2016-12-31 23:59:59", "utc")),
        ("UTC into a leap second: 1 s",
         inp("iso", "2016-12-31 23:59:60", "utc"), inp("iso", "2016-12-31 23:59:59", "utc")),
        ("UTC inside a leap second",
         inp("iso", "2016-12-31 23:59:60.75", "utc"), inp("iso", "2016-12-31 23:59:60.25", "utc")),
        ("UTC, a leap-second day: 86401 s",
         inp("iso", "2017-01-01 00:00:00", "utc"), inp("iso", "2016-12-31 00:00:00", "utc")),
        ("UTC, an ordinary day: 86400 s",
         inp("iso", "2016-12-31 00:00:00", "utc"), inp("iso", "2016-12-30 00:00:00", "utc")),
        ("UTC across the 1972-06-30 leap second",
         inp("iso", "1972-07-01 00:00:00", "utc"), inp("iso", "1972-06-30 23:59:59", "utc")),
        ("UTC across the 1972-01-01 step (1.107758 s)",
         inp("iso", "1972-01-01 00:00:00", "utc"), inp("iso", "1971-12-31 23:59:59", "utc")),
        ("UTC across the -0.1 s step of 1968-02-01",
         inp("iso", "1968-02-01 00:00:00", "utc"), inp("iso", "1968-01-31 23:59:59", "utc")),
        ("UTC, 1960 to 2100", inp("iso", "2100-01-01 00:00:00", "utc"),
         inp("iso", "1960-01-01 00:00:00", "utc")),
        ("UTC, backwards across a leap second",
         inp("iso", "2016-12-31 23:59:59", "utc"), inp("iso", "2017-01-01 00:00:00", "utc")),
        ("TT, 1 ns apart", inp("isot", "2000-01-01T12:00:00.000000001", "tt"),
         inp("isot", "2000-01-01T12:00:00", "tt")),
        ("TT, a Julian century", inp("jd", 2488070.0, "tt"), inp("jd", 2451545.0, "tt")),
        ("TDB, across a year", inp("isot", "2021-01-01T00:00:00", "tdb"),
         inp("isot", "2020-01-01T00:00:00", "tdb")),
        ("TCB, across a year", inp("isot", "2021-01-01T00:00:00", "tcb"),
         inp("isot", "2020-01-01T00:00:00", "tcb")),
        # The same clock reading in two scales.
        ("TT - TAI, same reading", inp("iso", same, "tt"), inp("iso", same, "tai")),
        ("TAI - UTC, same reading", inp("iso", same, "tai"), inp("iso", same, "utc")),
        ("UTC - TAI, same reading", inp("iso", same, "utc"), inp("iso", same, "tai")),
        ("TT - UTC, same reading", inp("iso", same, "tt"), inp("iso", same, "utc")),
        ("TDB - TT, same reading", inp("iso", same, "tdb"), inp("iso", same, "tt")),
        ("TCG - TT, same reading", inp("iso", same, "tcg"), inp("iso", same, "tt")),
        ("TCB - TDB, same reading", inp("iso", same, "tcb"), inp("iso", same, "tdb")),
        ("TT - TAI, same reading, in 1965", inp("iso", "1965-06-01 00:00:00", "tt"),
         inp("iso", "1965-06-01 00:00:00", "tai")),
        ("TAI - UTC, same reading, in 1965", inp("iso", "1965-06-01 00:00:00", "tai"),
         inp("iso", "1965-06-01 00:00:00", "utc")),
        ("TCB - TDB, same reading, in 2050", inp("iso", "2050-06-01 00:00:00", "tcb"),
         inp("iso", "2050-06-01 00:00:00", "tdb")),
        # Mixed scales.
        ("TT - UTC, a day apart", inp("isot", "2017-01-01T12:00:00", "tt"),
         inp("isot", "2016-12-31T12:00:00", "utc")),
        ("TDB - UTC", inp("isot", "2017-01-01T12:00:00", "tdb"),
         inp("isot", "2016-12-31T12:00:00", "utc")),
        ("TCB - TT", inp("jd", 2460000.5, "tcb"), inp("jd", 2451545.0, "tt")),
        ("UTC - TCB", inp("iso", "2024-01-01 00:00:00", "utc"), inp("jd", 2451545.0, "tcb")),
        ("TAI - TDB", inp("jd", 2451545.0, "tai"), inp("jd", 2451545.0, "tdb")),
        ("TCG - UTC", inp("jd", 2451545.0, "tcg"), inp("jd", 2451545.0, "utc")),
    ]
    rng = random.Random(SEED + 3)
    for _ in range(RANDOM_DIFFERENCES):
        a = inp("jd", random_value(rng, "jd"), pick(rng, SCALES))
        b = inp("isot", random_value(rng, "isot"), pick(rng, SCALES))
        cases.append(("random", a, b))
    return cases


def equal_instants() -> list[tuple[str, Time, Time]]:
    """One instant, held in two scales (each converted from the first)."""
    out = []
    for label, base in [
        ("J2000.0 TT", Time(2451545.0, format="jd", scale="tt")),
        ("2016 leap second, UTC", Time("2016-12-31 23:59:60.5", scale="utc")),
        ("1965, UTC", Time("1965-06-01 03:04:05.6", scale="utc")),
    ]:
        for s2, s1 in [("tt", "tai"), ("utc", "tt"), ("tdb", "tt"), ("tcb", "utc")]:
            out.append((f"one instant, {label}: {s2} - {s1}", getattr(base, s2),
                        getattr(base, s1)))
    return out


def difference_entry(label: str, t2: Time, t1: Time, i2: dict, i1: dict) -> dict:
    d = t2 - t1
    return {
        "label": label,
        "t2": i2,
        "t1": i1,
        "computed_in": d.scale,
        "delta": jds(d),
        "sec": float(d.sec),
        "jd": float(d.jd),
    }


def differences_section() -> list[dict]:
    out = []
    for label, a, b in difference_cases():
        entry, msgs = captured(lambda a=a, b=b, label=label: difference_entry(
            label, make(a), make(b), a, b))
        out.append(with_warnings(entry, msgs))
    for label, t2, t1 in equal_instants():
        # The operands are given by their own jd1, jd2, exactly as Astropy holds them.
        i2 = inp("jd", [float(t2._time.jd1), float(t2._time.jd2)], t2.scale)
        i1 = inp("jd", [float(t1._time.jd1), float(t1._time.jd2)], t1.scale)
        entry, msgs = captured(lambda label=label, i2=i2, i1=i1: difference_entry(
            label, make(i2), make(i1), i2, i1))
        out.append(with_warnings(entry, msgs))
    return out


# ---------------------------------------------------------------------------------------------
# Meta


def leap_second_meta() -> dict:
    table = erfa.leap_seconds.get()
    last = table[-1]
    first_dubious = next(
        y for y in range(2020, 2200)
        if captured(lambda y=y: erfa.dat(y, 1, 1, 0.0))[1]
    )
    bundled = iers.LeapSeconds.from_iers_leap_seconds(iers.IERS_LEAP_SECOND_FILE)
    return {
        "table": "ERFA's built-in (pyerfa's erfa.leap_seconds, never updated in this run)",
        "updated": erfa.leap_seconds._expires is not None,
        "entries": [[int(r["year"]), int(r["month"]), float(r["tai_utc"])] for r in table],
        "last_entry": {
            "year": int(last["year"]), "month": int(last["month"]),
            "tai_utc": float(last["tai_utc"]),
        },
        "expires": erfa.leap_seconds.expires.date().isoformat(),
        "expires_rule": (
            "pyerfa's inferred expiry, 180 days after the last entry, since no table with an "
            "expiry was loaded. Astropy 8's Time no longer calls update_leap_seconds() and "
            "doesn't check this date: nothing warns about it."
        ),
        "drift": (
            "Entries before 1972 hold TAI - UTC at the entry's start; between them UTC "
            "drifted, by ERFA's built-in rates (eraDat's drift table): TAI - UTC = "
            "tai_utc + (MJD - mjd0) * rate."
        ),
        "first_dubious_year": first_dubious,
        "dubious_rule": (
            "ERFA's eraDat flags a UTC year more than five after its release year (IYV), and "
            "one before 1960, as 'dubious year' (status +1, an ErfaWarning in Python); the "
            f"result is still computed with the last entry. Here years from {first_dubious} "
            "warn. A date before 1960 takes TAI - UTC = 0. dtf2d and utctai return the status "
            "of their last eraDat call, which is for the next day, so 1959-12-31 doesn't warn."
        ),
        "bundled_file_not_used": {
            "file": "astropy-iers-data's Leap_Second.dat",
            "astropy_iers_data": astropy_iers_data.__version__,
            "last_entry": {
                "year": int(bundled[-1]["year"]), "month": int(bundled[-1]["month"]),
                "tai_utc": float(bundled[-1]["tai_utc"]),
            },
            "expires": str(bundled.expires.iso if hasattr(bundled.expires, "iso")
                           else bundled.expires)[:10],
        },
    }


def default_scales() -> dict:
    samples = {
        "iso": "2000-01-01 00:00:00", "isot": "2000-01-01T00:00:00", "jd": 2451545.0,
        "mjd": 51544.0, "unix": 0.0, "jyear": 2000.0, "byear": 1950.0,
        "jyear_str": "J2000", "byear_str": "B1950", "yday": "2000:001", "fits": "2000-01-01",
    }
    return {fmt: Time(v, format=fmt).scale for fmt, v in samples.items()}


def main() -> None:
    sections = {
        "scales": scales_section(),
        "formats": formats_section(),
        "parsing": parsing_section(),
        "arithmetic": arithmetic_section(),
        "differences": differences_section(),
    }
    # Nothing read an IERS table (UT1 - UTC, polar motion): no case needs one.
    iers_opened = any(
        getattr(cls, "iers_table", None) is not None
        for cls in (iers.IERS, iers.IERS_A, iers.IERS_B, iers.IERS_Auto)
    )
    if iers_opened:
        raise RuntimeError("an IERS table was opened; the fixture must not depend on one")

    epoch = Time(0.0, format="unix")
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
                "astropy.utils.data.conf.allow_internet = False, set before Time is "
                "imported. No case uses UT1, sidereal time or a location, and the run checks "
                "that no IERS table was opened, so no UT1 - UTC or polar motion is involved."
            ),
            "iers_table_opened": iers_opened,
            "fast_parser": str(time_conf.use_fast_parser),
            "leap_seconds": leap_second_meta(),
            "representation": (
                "Astropy holds a time as two doubles, jd1 + jd2, in its own scale (for UTC, "
                "ERFA's quasi-JD, where a leap-second day's 86401 SI seconds fill one day). "
                "Every constructor and conversion ends in day_frac(a, b) "
                "(astropy/time/utils.py): two_sum(a, b) -> (s, e); day = round(s), half to "
                "even (np.round); (f, c) = two_sum(s - day, e); if f * sign(c) != 0.5 then "
                "day += round(f) else day += round(f + 2c); jd2 = (s - day) + e. So jd1 is a "
                "whole number and jd2 lies in [-0.5, 0.5]: a midnight is jd2 = +0.5 when "
                "round-half-even took the JD down (2000-01-01: 2451544.0, 0.5) and -0.5 when "
                "it took it up (2000-01-02: 2451546.0, -0.5). A scale conversion runs "
                "ERFA's functions hop by hop on the pair (each puts its offset on the part "
                "with the smaller magnitude) and applies day_frac once at the end. "
                "-0.0 is written as -0.0."
            ),
            "inputs": (
                "value is a string, a number, or [val1, val2] (Time(val1, val2, format, "
                "scale)). jd: day_frac(val1, val2). mjd: day_frac(val1, val2), jd1 += "
                "2400000.5, day_frac again. jyear / byear: erfa.epj2jd / epb2jd(val1 + val2), "
                "then day_frac. unix: (day, frac) = day_frac(val1, val2, divisor=86400), "
                "jd1 = epoch_jd1 + day, jd2 = epoch_jd2 + frac (the epoch 1970-01-01 "
                "00:00:00 UTC, below); in UTC, k = round(jd2) (Python's round, half to "
                "even) is moved, jd1 += k, jd2 -= k, with no further day_frac; given another "
                "scale, the pair is read as UTC (Time(jd1, jd2, format='jd', scale='utc'), "
                "so day_frac) and converted. Strings: erfa.dtf2d(scale, y, m, d, h, min, sec) "
                "then day_frac."
            ),
            "scales": (
                "For each input, getattr(t, scale) for utc, tai, tt, tdb, tcg and tcb, each "
                "one conversion chain from the input's scale (astropy MULTI_HOPS: utc-tai-tt-"
                "tdb-tcb, tt-tcg), jd1 and jd2 as Astropy holds them, and the ISO string at "
                "precision 9. warned: true marks a case where Astropy warned (warnings lists "
                "them): ERFA's dubious year for UTC after the year in leap_seconds, or a "
                "time past the end of a day."
            ),
            "formats": (
                "Each input in its own scale: jd = jd1 + jd2; mjd = (jd1 - 2400000.5) + jd2; "
                "jyear = erfa.epj(jd1, jd2); byear = erfa.epb(jd1, jd2); unix (below). "
                "jyear_str, byear_str, iso and isot are lists indexed by precision 0 to 9 "
                "(t.precision = p). jyear_str and byear_str are Python's '%.{p}f' of epj / "
                "epb with J or B before it: correctly rounded, exact ties to even (J2000.5 at "
                "precision 0 is J2000; JavaScript's toFixed gives 2001). iso and isot come "
                "from erfa.d2dtf(scale, p, jd1, jd2), which rounds the time of day to p "
                "decimals of a second (away from zero, ERFA's dnint), carries into the date, "
                "and on a UTC leap-second day counts 86401 s, so a time rounding up to "
                "midnight before the leap second is 23:59:60. The string is "
                "'{year:d}-{mon:02d}-{day:02d} {hour:02d}:{min:02d}:{sec:02d}' and, for p > "
                "0, '.' and the fraction zero-padded to p digits: the year is not padded "
                "('500-06-15')."
            ),
            "unix": (
                "TimeUnix: seconds since 1970-01-01 00:00:00 UTC with every UTC day counted "
                "as 86400 s: (jd1 - epoch_jd1) * 86400 + (jd2 - epoch_jd2) * 86400 on the "
                f"UTC jd1 and jd2, epoch ({float(epoch._time.jd1)!r}, "
                f"{float(epoch._time.jd2)!r}), the two products summed last. On a leap-second "
                "day the UTC quasi-JD spreads 86401 s over the day, so unix advances 86400 s "
                "over those 86401 SI seconds: it never repeats or jumps, and differs from "
                "POSIX time by up to 1 s that day. A time in another scale is converted to "
                "UTC first."
            ),
            "utc_day_length": (
                "ERFA gives a UTC day 86400 + dleap seconds, dleap = dat(tomorrow 0h) - "
                "(2 dat(today 12h) - dat(today 0h)): a leap second (1 s), the steps of "
                "drifting UTC before 1972 (-0.1 to +0.107758 s, and rounding-level values "
                "where only the rate changes), and on 1959-12-31 the jump from 0 to "
                "0.943482 s as UTC begins. dtf2d (parsing) and utctai / taiutc rescale the "
                "fraction of day by any dleap, but d2dtf (iso, isot) only when |dleap| > "
                "0.5 s, so on a pre-1972 step day the string read back differs from the one "
                "parsed by up to the step: '1961-07-31 23:59:59.9' prints as "
                "'1961-07-31 23:59:59.949999971'. Seconds past the shortened end of a "
                "negative-step day ('1968-01-31 23:59:59.95') draw ERFA's 'time is after "
                "end of day' warning."
            ),
            "default_scale_per_format": default_scales(),
            "default_scale_rule": (
                "TimeFormat._default_scale is 'utc' (iso, isot, jd, mjd, yday, fits); "
                "TimeEpochDate and TimeEpochDateString set 'tt' (jyear, byear, jyear_str, "
                "byear_str); TimeFromEpoch uses its epoch's scale ('utc' for unix). A string "
                "that guessing reads as jyear_str or byear_str ('J2000', 'B1950') is "
                "therefore TT, while '2000-01-01 12:00:00' is UTC."
            ),
            "arithmetic_rule": (
                "Time + TimeDelta(sec, format='sec') (a TimeDelta with no scale): if the "
                "time's scale is one a TimeDelta may have (tai, tt, tcg, tdb, tcb) the sum is "
                "taken in it; a UTC time is first converted to TAI. Then jd1 + delta.jd1 and "
                "jd2 + delta.jd2, day_frac of the two, and a conversion back to the time's "
                "own scale (Time.__add__ and __sub__ in astropy/time/core.py). The delta is "
                "day_frac(sec, 0, divisor=86400): q1 = sec / 86400, (p1, p2) = "
                "two_product(q1, 86400), (d1, d2) = two_sum(sec, -p1), d2 += 0, d2 -= p2, "
                "q2 = (d1 + d2) / 86400, then two_sum(q1, q2) and the rounding above. So UTC "
                "arithmetic counts SI seconds, leap seconds included."
            ),
            "difference_rule": (
                "t2 - t1 is a TimeDelta in t2's scale, or in TAI when t2 is UTC; t1 is "
                "converted to that scale (getattr), then jd1 - jd1 and jd2 - jd2, then "
                "day_frac. computed_in gives the scale. sec = jd1 * 86400 + jd2 * 86400 "
                "(each product exact), jd = jd1 + jd2."
            ),
            "tdb_rule": (
                "TDB - TT with no location (Time._get_delta_tdb_tt): erfa.dtdb(jd1, jd2, ut, "
                "0.0, 0.0, 0.0), where jd1, jd2 are the pair at that hop (TT going to TDB, "
                "TDB going to TT, used as if TT) and ut is the fraction of the UTC day "
                "(tt -> tai -> utc, then day_frac(jd1 - 0.5, jd2)[1]); ut only multiplies "
                "terms with u = v = 0, so it has no effect. TT -> TDB is erfa.tttdb(jd1, "
                "jd2, dtr), TDB -> TT erfa.tdbtt(jd1, jd2, dtr). The value is cached on the "
                "Time (_delta_tdb_tt) and carried by replicate(), so t.tdb.tt reuses the "
                "value computed at TT and returns t exactly, while a time built in TDB "
                "computes it at the TDB date (a difference under 1e-12 s, at most the last "
                "bit of jd2)."
            ),
            "other_scale_rules": (
                "TT = TAI + 32.184 s (erfa.taitt). TCG and TT: erfa.tttcg / tcgtt with "
                f"L_G = {erfa.ELG!r}; TCB and TDB: erfa.tdbtcb / tcbtdb with L_B = "
                f"{erfa.ELB!r} and TDB0 = -6.55e-5 s, all about 1977-01-01T00:00:32.184 TT. "
                "UTC and TAI: erfa.utctai / taiutc with the leap-second table."
            ),
            "parsing": (
                "Time(string) and Time(string, scale=...). Without a format, Astropy tries "
                "each string format in turn (datetime, ymdhms, iso, isot, yday, datetime64, "
                "fits, byear_str, jyear_str, astropy_time) and keeps the first that reads "
                "it; format is that one. scale_given is the scale passed (null: none). "
                "iso, isot and yday use a fast C parser for fixed-width fields, falling back "
                "to time.strptime ('%Y-%m-%d %H:%M:%S', then '%Y-%m-%d %H:%M', then "
                "'%Y-%m-%d'; '2000-1-1' passes), and everything after the last '.' is a "
                "fraction of a second (float('.123456789123')). A trailing 'Z' is "
                "accepted by iso and isot only with scale utc (or none). Time-zone offsets, "
                "'UTC' suffixes, surrounding spaces, a lower-case 't', commas, '/', bare "
                "numbers, 'now' and '' are refused. Seconds of 60 or more (to 99) on any "
                "day, and 23:59:60 on a day with no leap second, are accepted with ERFA's "
                "'time is after end of day' warning and carried into the next minute or "
                "day: '2000-01-01 23:59:60' is 2000-01-02T00:00:00. A FITS string with a "
                "scale in parentheses is accepted, with a deprecation warning, and sets the "
                "scale. jyear_str and byear_str take the first character as J or B in either "
                "case and the rest as float(), so 'j2000', 'J 2000', 'J2000.0 ', 'J.5' and "
                "'J1e3' are read. refused: true gives the exception's class and message; "
                "reasons splits the message by format."
            ),
            "arithmetic": (
                "t + TimeDelta(sec, format='sec') or t - TimeDelta(sec, format='sec') (op). "
                "delta is the TimeDelta's jd1, jd2; time_jd the time's; computed_in the "
                "scale the sum was taken in; result its scale (the time's), jd1, jd2 and ISO "
                "at precision 9."
            ),
            "differences": (
                "(t2 - t1) as a TimeDelta: computed_in its scale, delta its jd1 and jd2, "
                "sec and jd. 'one instant' cases hold one instant in two scales, each "
                "converted by Astropy from a base time and given here by its own jd1 and jd2 "
                "as [val1, val2] (Time(jd1, jd2, format='jd'), which keeps them exactly): "
                "their difference is 0 up to the rounding of the conversions."
            ),
        },
        **sections,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(fixture, f, indent=1, allow_nan=False, ensure_ascii=False)
        f.write("\n")
    counts = {k: len(v) for k, v in sections.items()}
    print(f"Wrote {OUT}: {counts}")
    warned = {k: sum(1 for e in v if e.get("warned")) for k, v in sections.items()}
    refused = sum(1 for e in sections["parsing"] if e.get("refused"))
    print(f"Warned: {warned}; parsing refused: {refused}")


if __name__ == "__main__":
    main()
