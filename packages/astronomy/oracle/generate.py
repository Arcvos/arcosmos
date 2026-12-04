"""Write test fixtures for the astronomy package's units and quantities, computed by Astropy.

Run from the repo root:

    uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate.py

Units are written in our syntax and translated to Astropy's by `to_astropy`; the fixture keeps
our string. Uncertainties are propagated by the `uncertainties` package (first order, independent
inputs), with Astropy supplying the unit factors. Every number is written as Python's repr gives
it: nothing is rounded.
"""

from __future__ import annotations

import datetime
import json
import platform
import re
from pathlib import Path

import astropy
import astropy.constants as const
import astropy.units as u
import uncertainties
from astropy.coordinates import Distance
from uncertainties import ufloat, umath

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "test" / "fixtures" / "astropy.json"
COMMAND = "uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate.py"

# Our symbols that Astropy spells differently. Everything else (`^` for powers, parentheses,
# a space for products) Astropy's generic format reads as we write it.
RENAMES = {"ly": "lyr"}

# Every unit the TypeScript library must know, in our syntax. S_earth is left out: Astropy has
# no equivalent.
UNITS = [
    # length
    "m", "km", "cm", "mm", "um", "nm", "au", "AU", "pc", "kpc", "Mpc", "ly", "lyr",
    "R_sun", "R_earth", "R_jup", "Angstrom",
    # mass
    "g", "kg", "M_sun", "M_earth", "M_jup",
    # time
    "s", "ms", "min", "h", "d", "yr", "kyr", "Myr", "Gyr",
    # temperature
    "K",
    # angle and solid angle
    "rad", "mrad", "deg", "arcmin", "arcsec", "mas", "uas", "hourangle", "sr",
    # frequency
    "Hz", "kHz", "MHz", "GHz",
    # energy and power
    "J", "erg", "eV", "keV", "W", "L_sun",
    # spectral flux density
    "Jy", "mJy",
    # speed
    "km/s", "m/s", "cm/s", "au/d", "pc/Myr",
    # angular speed
    "mas/yr", "arcsec/yr", "deg/d",
    # acceleration
    "cm/s^2", "m/s^2",
    # energy flux and power
    "W/m^2", "erg/(cm^2 s)", "erg/s",
    # density
    "g/cm^3", "kg/m^3",
    # solid angle
    "deg^2", "arcmin^2",
    # the gravitational constant's unit
    "m^3/(kg s^2)",
]

# Logarithmic units: listed with their physical type, no SI factor, and converted by value.
LOG_UNITS = ["mag", "dex", "log10(L_sun)", "log10(W)", "log10(cm/s^2)", "log10(m/s^2)"]

# Pairs Astropy must refuse with UnitConversionError (no equivalencies).
INCOMPATIBLE = [
    ("pc", "s"),
    ("deg", "m"),
    ("mas/yr", "km/s"),
    ("J", "W"),
    ("Jy", "W/m^2"),
    ("kg", "M_sun/s"),
    ("rad", ""),
    ("deg", ""),
    ("mas/yr", "Hz"),
    ("sr", "rad"),
    ("deg^2", "deg"),
    ("K", "eV"),
    ("Hz", "keV"),
    ("Angstrom", "Hz"),
    ("erg/s", "erg"),
    ("g/cm^3", "kg"),
    ("m/s^2", "m/s"),
    ("m^3/(kg s^2)", "m^3/s^2"),
]

LOG_PAIRS = [
    ("mag", "dex"),
    ("dex", "mag"),
    ("log10(L_sun)", "log10(W)"),
    ("log10(W)", "log10(L_sun)"),
    ("log10(cm/s^2)", "log10(m/s^2)"),
    ("log10(m/s^2)", "log10(cm/s^2)"),
]
LOG_VALUES = [-1.2, 0.0, 1.0, 1.5, 4.437]

# Between log10 of a unit and the unit (u.dex(X) and X), and mag and dex and a plain number.
# Each value also has its ends, value + sigma and value - sigma, converted: the package converts
# an error's ends, since the map isn't linear. sigma is 0.1 in a log unit, 10% of a linear value.
LOG_LINEAR = [
    ("log10(L_sun)", "L_sun", [-1.2, 0.0, 1.0, 5.25]),
    ("log10(L_sun)", "W", [0.0, 4.437]),
    ("log10(W)", "L_sun", [26.583, 30.0]),
    ("log10(cm/s^2)", "m/s^2", [2.0, 4.437]),
    ("mag", "", [-1.46, 0.0, 2.5, 15.0]),
    ("dex", "", [-0.5, 0.0, 0.3]),
    ("L_sun", "log10(L_sun)", [0.01, 1.0, 3.5, 1e5]),
    ("W", "log10(L_sun)", [3.828e26, 1e30]),
    ("m/s^2", "log10(cm/s^2)", [9.80665, 274.0]),
    ("", "mag", [1e-6, 0.1, 1.0, 2.0]),
    ("", "dex", [0.5, 1.0, 2.0]),
]
# Pairs Astropy must refuse: log10 of one kind and a unit of another.
LOG_LINEAR_INCOMPATIBLE = [
    ("log10(L_sun)", "m"),
    ("mag", "W"),
    ("L_sun", "mag"),
    ("L_sun", "log10(m)"),
    ("dex", "L_sun"),
]


def q(value: float, sigma: float, unit: str) -> dict:
    return {"value": value, "sigma": sigma, "unit": unit}


# Propagation cases: (op, a, b or exponent, result unit in our syntax). "" is dimensionless.
PROPAGATION = [
    # plus: b is converted to a's unit first
    ("plus", q(1.3, 0.05, "pc"), q(2.7, 0.1, "pc"), "pc"),
    ("plus", q(1.3, 0.05, "pc"), q(4.2465, 0.0003, "ly"), "pc"),
    ("plus", q(4.2465, 0.0003, "ly"), q(1.3, 0.05, "pc"), "ly"),
    ("plus", q(-12.3, 0.4, "km/s"), q(850.0, 20.0, "m/s"), "km/s"),
    ("plus", q(0.0, 0.1, "mas"), q(0.0021, 0.0001, "arcsec"), "mas"),
    ("plus", q(-23.5, 0.01, "deg"), q(30.0, 0.5, "arcmin"), "deg"),
    ("plus", q(1.0, 0.0, "M_sun"), q(1e30, 1e28, "kg"), "M_sun"),
    ("plus", q(1e-20, 1e-22, "J"), q(5e-14, 1e-15, "erg"), "J"),
    ("plus", q(1.5, 0.1, "d"), q(6.0, 0.5, "h"), "h"),
    # minus
    ("minus", q(10.0, 0.3, "pc"), q(12.5, 0.4, "pc"), "pc"),
    ("minus", q(1.0, 1e-9, "au"), q(1.0e8, 0.0, "km"), "au"),
    ("minus", q(-350.2, 0.3, "mas/yr"), q(-0.1, 0.001, "arcsec/yr"), "mas/yr"),
    ("minus", q(4567.0, 1.0, "Myr"), q(4.5, 0.05, "Gyr"), "Myr"),
    ("minus", q(1.2, 0.1, "Jy"), q(300.0, 10.0, "mJy"), "mJy"),
    ("minus", q(3e30, 1e29, "kg"), q(1.0, 0.01, "M_sun"), "kg"),
    # times
    ("times", q(1.2, 0.1, "mas"), q(3.0, 0.2, "yr"), "arcsec yr"),
    ("times", q(10.0, 1.0, "km/s"), q(2.0, 0.1, "Myr"), "pc"),
    ("times", q(5.0, 0.2, "kg"), q(9.81, 0.01, "m/s^2"), "kg m/s^2"),
    ("times", q(-3.5, 0.2, "m"), q(4.0, 0.3, "s"), "m s"),
    ("times", q(2.0, 0.0, "R_sun"), q(3.0, 0.1, "R_sun"), "R_sun^2"),
    ("times", q(1e-20, 1e-21, "g"), q(1e30, 1e28, "cm/s^2"), "kg m/s^2"),
    ("times", q(1361.0, 1.0, "W/m^2"), q(1.0e14, 1e12, "m^2"), "W"),
    ("times", q(1.4204e9, 1.0, "Hz"), q(1e-3, 1e-6, "s"), ""),
    ("times", q(1.0, 0.01, "L_sun"), q(10.0, 1.0, "Gyr"), "erg"),
    ("times", q(-2.0, 0.1, "deg"), q(-3.0, 0.2, "deg"), "arcmin^2"),
    # div
    ("div", q(25.0, 1.0, "km/s"), q(3.0, 0.2, "pc"), "km/(s pc)"),
    ("div", q(7000.0, 200.0, "km/s"), q(100.0, 5.0, "Mpc"), "km/(s Mpc)"),
    ("div", q(1.0, 0.004, "R_sun"), q(109.0, 1.0, "R_earth"), ""),
    ("div", q(2.3, 0.2, "M_jup"), q(15.0, 1.0, "M_earth"), ""),
    ("div", q(1.0, 0.001, "au"), q(365.25, 0.01, "d"), "km/s"),
    ("div", q(100.0, 5.0, "pc"), q(20.0, 2.0, "km/s"), "Myr"),
    ("div", q(3.828e33, 1e31, "erg"), q(1.0, 0.0, "s"), "L_sun"),
    ("div", q(1e-20, 2e-21, "kg"), q(1e-6, 1e-8, "m^3"), "g/cm^3"),
    ("div", q(-0.35, 0.02, "arcsec"), q(2.5, 0.1, "yr"), "mas/yr"),
    ("div", q(1361000.0, 1000.0, "erg/(cm^2 s)"), q(1361.0, 1.0, "W/m^2"), ""),
    # pow: "exponent" replaces b
    ("pow", q(3.0, 0.2, "pc"), 2, "pc^2"),
    ("pow", q(2.0, 0.1, "R_sun"), 3, "m^3"),
    ("pow", q(0.25, 0.01, "s"), -1, "Hz"),
    ("pow", q(-4.0, 0.1, "s"), -1, "Hz"),
    ("pow", q(41252.96, 1.0, "deg^2"), 0.5, "deg"),
    ("pow", q(9.0, 0.6, "arcmin^2"), 0.5, "arcsec"),
    ("pow", q(2.0, 0.1, "ms"), -2, "Hz^2"),
    ("pow", q(1e-20, 1e-22, "m"), 3, "cm^3"),
    ("pow", q(3e30, 1e29, "cm"), 2, "km^2"),
    ("pow", q(-2.0, 0.1, "km/s"), 2, "m^2/s^2"),
    ("pow", q(-1.5, 0.1, "mas"), 3, "mas^3"),
    ("pow", q(4.0, 0.2, "km/s"), -1, "s/km"),
]

# Distances from parallaxes (Distance(parallax=...)) and distance moduli (Distance.distmod), with
# errors to first order by the uncertainties package. (value, sigma, unit in our syntax).
PARALLAXES = [
    (768.0665, 0.0499, "mas"),   # Proxima Centauri, Gaia DR3
    (2.0, 0.1, "mas"),
    (0.00512, 0.0001, "arcsec"),
    (0.05, 0.02, "mas"),
    (100.0, 0.0, "mas"),
]
DISTANCES = [
    (10.0, 0.5, "pc"),
    (1.302, 0.0001, "pc"),
    (4.2465, 0.0003, "ly"),
    (8.15, 0.15, "kpc"),
    (500.0, 0.0, "pc"),
]

# Constants by Astropy's name, with their SI unit in our syntax.
CONSTANTS = {
    "c": "m/s",
    "G": "m^3/(kg s^2)",
    "au": "m",
    "pc": "m",
    "R_sun": "m",
    "M_sun": "kg",
    "L_sun": "W",
    "GM_sun": "m^3/s^2",
    "R_earth": "m",
    "M_earth": "kg",
    "GM_earth": "m^3/s^2",
    "R_jup": "m",
    "M_jup": "kg",
    "GM_jup": "m^3/s^2",
}


def to_astropy(unit: str) -> u.UnitBase | u.FunctionUnitBase:
    """Translate a unit in our syntax to Astropy's.

    - "" is dimensionless.
    - `log10(X)` is `u.dex(X)`; bare `mag` and `dex` are Astropy's magnitude and dex of a
      dimensionless quantity (`u.MagUnit()`, `u.DexUnit()`).
    - Symbols in RENAMES are renamed (`ly` is Astropy's `lyr`).
    - The rest (`^`, `/`, parentheses, spaces) goes to Astropy's generic parser as written,
      which raises on anything it doesn't know.
    """
    s = unit.strip()
    if s == "":
        return u.dimensionless_unscaled
    log = re.fullmatch(r"log10\((.*)\)", s)
    if log:
        return u.DexUnit(to_astropy(log.group(1)))
    if s == "mag":
        return u.MagUnit()
    if s == "dex":
        return u.DexUnit()
    s = re.sub(r"[A-Za-z_]+", lambda m: RENAMES.get(m.group(0), m.group(0)), s)
    return u.Unit(s, format="generic")


def physical_type(unit: str) -> str:
    return str(to_astropy(unit).physical_type)


def units_section() -> list[dict]:
    out = []
    for unit in UNITS:
        x = to_astropy(unit)
        out.append(
            {
                "unit": unit,
                "astropy": x.to_string(),
                "si_factor": float(x.si.scale),
                "physical_type": physical_type(unit),
            }
        )
    for unit in LOG_UNITS:
        x = to_astropy(unit)
        out.append(
            {
                "unit": unit,
                "astropy": x.to_string(),
                "si_factor": None,
                "physical_type": physical_type(unit),
            }
        )
    return out


def conversions_section() -> list[dict]:
    out = []
    for a in UNITS:
        for b in UNITS:
            if a == b or physical_type(a) != physical_type(b):
                continue
            # Raises if a physical type ever groups units Astropy can't convert.
            factor = to_astropy(a).to(to_astropy(b))
            out.append({"from": a, "to": b, "factor": float(factor)})
    return out


def incompatible_section() -> list[dict]:
    out = []
    for a, b in INCOMPATIBLE:
        try:
            factor = to_astropy(a).to(to_astropy(b))
        except u.UnitConversionError:
            out.append({"from": a, "to": b})
        else:
            raise AssertionError(f"Astropy converts {a!r} to {b!r} (factor {factor!r})")
    return out


def log_conversions_section() -> list[dict]:
    out = []
    for a, b in LOG_PAIRS:
        for value in LOG_VALUES:
            expected = (value * to_astropy(a)).to(to_astropy(b)).value
            out.append({"from": a, "to": b, "value": value, "expected": float(expected)})
    return out


def log_linear_section() -> list[dict]:
    out = []
    for a, b, values in LOG_LINEAR:
        log_from = to_astropy(a).__class__.__name__ in ("DexUnit", "MagUnit")
        for value in values:
            sigma = 0.1 if log_from else 0.1 * value
            def convert(x: float) -> float:
                return float((x * to_astropy(a)).to(to_astropy(b)).value)
            center = convert(value)
            ends = [convert(value + sigma) - center, convert(value - sigma) - center]
            out.append({"from": a, "to": b, "value": value, "sigma": sigma, "expected": center,
                        "plus": max(ends), "minus": min(ends)})
    return out


def log_linear_incompatible_section() -> list[dict]:
    out = []
    for a, b in LOG_LINEAR_INCOMPATIBLE:
        try:
            converted = (1.0 * to_astropy(a)).to(to_astropy(b))
        except u.UnitConversionError:
            out.append({"from": a, "to": b})
        else:
            raise AssertionError(f"Astropy converts {a!r} to {b!r} ({converted!r})")
    return out


def distances_section() -> dict:
    parallaxes = []
    for value, sigma, unit in PARALLAXES:
        mas = float((1.0 * to_astropy(unit)).to(u.mas).value)
        d = Distance(parallax=value * to_astropy(unit))
        r = 1000 / measured(value * mas, sigma * mas)
        parallaxes.append({"value": value, "sigma": sigma, "unit": unit, "distance_pc": float(d.pc),
                           "distance_sigma_pc": float(getattr(r, "std_dev", 0.0))})
    moduli = []
    for value, sigma, unit in DISTANCES:
        pc = float((1.0 * to_astropy(unit)).to(u.pc).value)
        d = Distance(value * to_astropy(unit))
        x = measured(value * pc, sigma * pc)
        r = 5 * umath.log10(x) - 5
        moduli.append({"value": value, "sigma": sigma, "unit": unit, "distmod_mag": float(d.distmod.value),
                       "distmod_sigma_mag": float(getattr(r, "std_dev", 0.0))})
    return {"parallaxes": parallaxes, "moduli": moduli}


def measured(value: float, sigma: float):
    """A ufloat, or a plain float when exact (the same to first order, without the
    `uncertainties` package's warning about a zero std_dev)."""
    return ufloat(value, sigma) if sigma else float(value)


def propagation_section() -> list[dict]:
    out = []
    for op, a, other, result_unit in PROPAGATION:
        ua = to_astropy(a["unit"])
        x = measured(a["value"], a["sigma"])
        case: dict = {"op": op, "a": a}
        if op == "pow":
            exponent = other
            case["exponent"] = exponent
            r = x**exponent
            natural = ua**exponent
        else:
            b = other
            ub = to_astropy(b["unit"])
            y = measured(b["value"], b["sigma"])
            case["b"] = b
            if op in ("plus", "minus"):
                y = y * ub.to(ua)
                r = x + y if op == "plus" else x - y
                natural = ua
            elif op == "times":
                r = x * y
                natural = ua * ub
            elif op == "div":
                r = x / y
                natural = ua / ub
            else:
                raise ValueError(op)
        factor = float(natural.to(to_astropy(result_unit)))
        case["result_unit"] = result_unit
        case["value"] = float(getattr(r, "nominal_value", r)) * factor
        case["sigma"] = float(getattr(r, "std_dev", 0.0)) * factor
        out.append(case)
    return out


def constants_section() -> dict:
    out = {}
    for name, unit in CONSTANTS.items():
        c = getattr(const, name)
        if c.si.unit != to_astropy(unit):
            raise AssertionError(f"{name} is in {c.si.unit}, not {unit!r}")
        entry: dict = {"name": c.name, "value": float(c.si.value)}
        if c.uncertainty:
            entry["sigma"] = float(c.uncertainty)
        entry["unit"] = unit
        entry["reference"] = c.reference
        out[name] = entry
    out["yr"] = {
        "name": "Julian year",
        "value": float(u.yr.to(u.s)),
        "unit": "s",
        "reference": "astropy.units.yr (365.25 d)",
    }
    out["ly"] = {
        "name": "Light year",
        "value": float(u.lyr.to(u.m)),
        "unit": "m",
        "reference": "astropy.units.lyr (c times the Julian year)",
    }
    return out


def main() -> None:
    fixture = {
        "meta": {
            "astropy": astropy.__version__,
            "uncertainties": uncertainties.__version__,
            "python": platform.python_version(),
            "generated": datetime.datetime.now(datetime.UTC).date().isoformat(),
            "command": COMMAND,
            "si_factor": "astropy.units.Unit(x).si.scale",
            "constants": {
                "physical": astropy.physical_constants.get(),
                "astronomical": astropy.astronomical_constants.get(),
            },
            "translation": (
                "Units are in our syntax. For Astropy: ly is lyr, log10(X) is u.dex(X), "
                "mag and dex are u.MagUnit() and u.DexUnit(), \"\" is dimensionless; "
                "^, / and parentheses are read by Astropy's generic format as written."
            ),
            "distances": (
                "Distance(parallax=...).pc and Distance(d).distmod; errors to first order by the "
                "uncertainties package, of 1000 / parallax in mas and 5 log10(d / pc) - 5."
            ),
            "propagation": (
                "uncertainties package, first order, independent inputs. plus and minus "
                "convert b to a's unit first; the result is then converted from the natural "
                "unit (a, a b, a/b, a^n) to result_unit."
            ),
        },
        "units": units_section(),
        "conversions": conversions_section(),
        "incompatible": incompatible_section(),
        "log_conversions": log_conversions_section(),
        "log_linear": log_linear_section(),
        "log_linear_incompatible": log_linear_incompatible_section(),
        "propagation": propagation_section(),
        "distances": distances_section(),
        "constants": constants_section(),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(fixture, f, indent=1, allow_nan=False)
        f.write("\n")
    counts = {k: len(v) for k, v in fixture.items() if k != "meta"}
    print(f"Wrote {OUT}: {counts}")


if __name__ == "__main__":
    main()
