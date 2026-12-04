"""Responses stay JSON, as the API sends them. These turn the parts that are values into
Astropy's types, keeping each value's uncertainty beside it. They need Astropy
(`pip install "arcosmos[astropy]"`), imported only when called."""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from dataclasses import dataclass
from functools import cache
from typing import TYPE_CHECKING, Any, Literal

if TYPE_CHECKING:
    from astropy.coordinates import SkyCoord
    from astropy.units import Quantity, UnitBase

#: Earth's insolation, the unit of the API's `insolation_flux`: the IAU 2015 nominal solar
#: irradiance (Resolution B3), 1361 W/m^2. Astropy has no such unit.
SOLAR_IRRADIANCE_W_M2 = 1361.0


def _units() -> Any:
    try:
        import astropy.units as u
    except ImportError as e:  # pragma: no cover - depends on the environment
        raise ImportError('This needs Astropy: pip install "arcosmos[astropy]"') from e
    return u


@cache
def _s_earth() -> UnitBase:
    u = _units()
    return u.def_unit(
        "S_earth", SOLAR_IRRADIANCE_W_M2 * u.W / u.m**2, doc="Earth's insolation (IAU 2015 nominal, 1361 W/m^2)"
    )


@cache
def unit(text: str | None) -> UnitBase:
    """The Astropy unit for a unit as the API writes it.

    Astropy reads most as they are (`mas/yr`, `R_earth`, `L_sun`). The rest: `ly` is `lyr`,
    `log10(X)` is `dex(X)`, `mag` and `dex` are Astropy's logarithmic units of a plain number
    (`MagUnit()`, `DexUnit()`, equal to `u.mag` and `u.dex`), and `S_earth` (Earth's
    insolation) is defined here, as 1361 W/m^2. None (a dimensionless value) is dimensionless.
    """
    u = _units()
    if text is None or text == "":
        return u.dimensionless_unscaled
    log = re.fullmatch(r"log10\((.+)\)", text)
    if log:
        return u.dex(unit(log.group(1)))
    special = {"mag": u.MagUnit(), "dex": u.DexUnit(), "ly": u.lyr, "S_earth": _s_earth()}
    if text in special:
        return special[text]
    return u.Unit(text.replace("^", "**"), parse_strict="raise")


def _is_function_unit(value: Any) -> bool:
    return hasattr(value, "function_unit")


def _logarithmic(of: Any) -> Any:
    """Astropy's bare `u.mag` and `u.dex` are only the units of a logarithm, which convert to no
    plain number; as the logarithm of a plain number (`MagUnit()`, `DexUnit()`) they do."""
    u = _units()
    if of is u.mag:
        return u.MagUnit()
    if of is u.dex:
        return u.DexUnit()
    return of


@dataclass(frozen=True)
class Symmetric:
    """A one-sigma error, in the value's unit (`mag` or `dex` for a logarithmic value)."""

    sigma: Quantity


@dataclass(frozen=True)
class Asymmetric:
    """Upper and lower errors as published: `plus` at least 0, `minus` at most 0."""

    plus: Quantity | None
    minus: Quantity | None


@dataclass(frozen=True)
class Percentiles:
    """The 16th and 84th percentiles of a distribution whose median is the value."""

    p16: Quantity | None
    p84: Quantity | None


@dataclass(frozen=True)
class ErrorEllipse:
    """An error ellipse, as SIMBAD gives for a proper motion: the uncertainty of the motion as a
    vector, so both of its components carry the same ellipse. Its axes are one-sigma errors in
    the value's unit; `angle` is the major axis's position angle, east of north. Any part may be
    None where the catalog leaves it out."""

    major: Quantity | None
    minor: Quantity | None
    angle: Quantity | None


Uncertainty = Symmetric | Asymmetric | Percentiles | ErrorEllipse


@dataclass(frozen=True)
class Measured:
    """A measurement as an Astropy Quantity, with its uncertainty and limit beside it.

    Astropy's Quantity holds no uncertainty, so this keeps it, in the form the source
    published it. `value` is the plain Quantity for Astropy's own functions.
    """

    value: Quantity
    uncertainty: Uncertainty | None = None
    #: Set when the value is an upper or lower limit rather than a measurement.
    limit: Literal["upper", "lower"] | None = None

    @property
    def sigma(self) -> Quantity | None:
        """The one-sigma error when the uncertainty is symmetric; None otherwise."""
        return self.uncertainty.sigma if isinstance(self.uncertainty, Symmetric) else None

    def to(self, target: str | UnitBase) -> Measured:
        """The measurement in another unit, its uncertainty and limit converted with it, as
        `@arcosmos/astronomy`'s `to()` converts them.

        Between linear units, or between logarithmic ones (`log10(L_sun)` and `mag(L_sun)`), an
        error scales with the value. Between a logarithm and its unit (`log10(L_sun)` and
        `L_sun`, or `mag` and `dex` and a plain number) the map isn't linear, so each end of the
        error converts and a symmetric error becomes an Asymmetric one; percentiles convert as
        points. A magnitude runs the other way, so to or from one, plus and minus swap, as do the
        percentiles and an upper and a lower limit.

        Raises ValueError for a value or an end of its error at zero or below going into a
        logarithm, which has none, and for an error ellipse going into or out of one.
        """
        u = _units()
        goal = _logarithmic(unit(target) if isinstance(target, str) else u.Unit(target))
        here = _logarithmic(self.value.unit)
        value = self.value if here is self.value.unit else self.value.value * here
        if _is_function_unit(here) != _is_function_unit(goal):
            return _log_linear(self, value, goal)
        if _is_function_unit(here):
            # One logarithm to another: x' = a x + b, so an error scales by a (-2.5 from dex to
            # mag), and the value converts first so that unlike kinds raise.
            converted = value.to(goal)
            scale = (1 * here.function_unit).to_value(goal.function_unit)
            return _scaled(self, converted, goal, goal.function_unit, flip=scale < 0)
        return _scaled(self, value.to(goal), goal, goal, flip=False)

    def __str__(self) -> str:
        number = self.value.value
        unit_text = str(self.value.unit)
        def side(q: Quantity | None) -> str:
            return "?" if q is None else f"{q.value:+}"

        u_ = self.uncertainty
        if isinstance(u_, Symmetric):
            text = f"{number} ± {u_.sigma.value}"
        elif isinstance(u_, Asymmetric):
            text = f"{number} {side(u_.plus)} {side(u_.minus)}"
        elif isinstance(u_, Percentiles):
            p16 = "?" if u_.p16 is None else u_.p16.value
            p84 = "?" if u_.p84 is None else u_.p84.value
            text = f"{number} (16th to 84th percentiles {p16} to {p84})"
        elif isinstance(u_, ErrorEllipse):
            axes = " × ".join("?" if a is None else f"{a.value}" for a in (u_.major, u_.minor))
            angle = "?" if u_.angle is None else f"{u_.angle.value}"
            text = f"{number} (error ellipse {axes} at {angle} deg)"
        else:
            text = f"{number}"
        prefix = {"upper": "< ", "lower": "> ", None: ""}[self.limit]
        return f"{prefix}{text} {unit_text}".rstrip()


_FLIPPED: dict[str | None, Literal["upper", "lower"] | None] = {"upper": "lower", "lower": "upper", None: None}


def _scaled(m: Measured, value: Quantity, goal: Any, error_unit: Any, *, flip: bool) -> Measured:
    """`m` at `value`, converted by a linear map (a change of unit, or one logarithm to
    another): an error converts to `error_unit`, a percentile to `goal`. `flip` when the map
    runs the other way, as dex to mag does."""

    def side(x: Quantity | None) -> Quantity | None:
        return None if x is None else x.to(error_unit)

    def axis(x: Quantity | None) -> Quantity | None:
        return None if x is None else abs(x.to(error_unit))

    def point(x: Quantity | None) -> Quantity | None:
        return None if x is None else x.to(goal)

    e = m.uncertainty
    converted: Uncertainty | None = None
    if isinstance(e, Symmetric):
        converted = Symmetric(abs(e.sigma.to(error_unit)))
    elif isinstance(e, Asymmetric):
        converted = Asymmetric(side(e.minus), side(e.plus)) if flip else Asymmetric(side(e.plus), side(e.minus))
    elif isinstance(e, Percentiles):
        converted = Percentiles(point(e.p84), point(e.p16)) if flip else Percentiles(point(e.p16), point(e.p84))
    elif isinstance(e, ErrorEllipse):
        converted = ErrorEllipse(axis(e.major), axis(e.minor), e.angle)
    return Measured(value, converted, _FLIPPED[m.limit] if flip else m.limit)


def _log_linear(m: Measured, value: Quantity, goal: Any) -> Measured:
    """`m` between a logarithm and its unit: value = factor 10^(k x), k = 1 for dex and -0.4 for
    mag. Each end of an error converts, so a symmetric error becomes an Asymmetric one."""
    u = _units()
    to_linear = _is_function_unit(value.unit)
    log, linear = (value.unit, goal) if to_linear else (goal, value.unit)
    if not log.physical_unit.is_equivalent(linear):
        raise u.UnitConversionError(f"'{value.unit}' and '{goal}' are not convertible")
    flip = (1 * log.function_unit).to_value(u.dex) < 0
    error_unit = goal if to_linear else goal.function_unit

    def has_logarithm(x: Quantity, problem: str) -> None:
        if not to_linear and not x.value > 0:
            raise ValueError(f"{problem}, which has no logarithm: it can't convert to {goal}")

    has_logarithm(value, f"The value is {value}")
    center = float(value.to_value(goal))

    def end(dx: Quantity | None) -> Quantity | None:
        """Where value + dx lands, less where the value does."""
        if dx is None:
            return None
        if dx.value == 0:
            return 0 * error_unit
        moved = value + dx
        has_logarithm(moved, f"{m} reaches {moved}")
        return (float(moved.to_value(goal)) - center) * error_unit

    def point(x: Quantity | None) -> Quantity | None:
        if x is None:
            return None
        has_logarithm(x, f"{m} has a percentile at {x}")
        return x.to(goal)

    e = m.uncertainty
    converted: Uncertainty | None = None
    if isinstance(e, ErrorEllipse):
        raise ValueError(f"{m} has an error ellipse, which can't go into or out of a logarithmic unit")
    if isinstance(e, Symmetric):
        if e.sigma.value == 0:
            converted = Symmetric(0 * error_unit)
        else:
            up, down = end(e.sigma), end(-e.sigma)
            converted = Asymmetric(down, up) if flip else Asymmetric(up, down)
    elif isinstance(e, Asymmetric):
        converted = Asymmetric(end(e.minus), end(e.plus)) if flip else Asymmetric(end(e.plus), end(e.minus))
    elif isinstance(e, Percentiles):
        converted = Percentiles(point(e.p84), point(e.p16)) if flip else Percentiles(point(e.p16), point(e.p84))
    return Measured(center * goal, converted, _FLIPPED[m.limit] if flip else m.limit)


def quantity(measurement: Mapping[str, Any]) -> Measured:
    """A measurement as an Astropy Quantity, its uncertainty and limit kept beside it.

    Takes anything the API gives with `value`, `unit` and `uncertainty`: a measurement, a
    derived value, a star's `distance` or `parallax`.

    ```python
    parallax = next(m for m in obj["data"]["measurements"] if m["quantity"] == "parallax")
    quantity(parallax).to("arcsec")  # Measured, the error converted too
    quantity(parallax).value  # the plain astropy Quantity
    ```

    A label (a spectral type) isn't a quantity, and raises; so does a position, which goes to
    `sky_coord`. A proper motion's error ellipse is kept, as an ErrorEllipse.
    """
    if "value" not in measurement and "ra" in measurement:
        raise TypeError("A position isn't one quantity: use sky_coord")
    value = measurement.get("value")
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"{value!r} is a label, not a number")
    if not math.isfinite(value):
        raise ValueError(f"{value!r} is not a finite number")
    u = _units()
    of = unit(measurement.get("unit"))
    error_unit = of.function_unit if _is_function_unit(of) else of
    raw = measurement.get("uncertainty")
    uncertainty: Uncertainty | None = None
    if raw is not None:
        kind = raw.get("kind")

        def q(x: float | None, in_unit: Any) -> Quantity | None:
            return None if x is None else x * in_unit

        if kind == "symmetric":
            uncertainty = Symmetric(raw["value"] * error_unit)
        elif kind == "asymmetric":
            uncertainty = Asymmetric(q(raw.get("plus"), error_unit), q(raw.get("minus"), error_unit))
        elif kind == "percentiles":
            uncertainty = Percentiles(q(raw.get("p16"), of), q(raw.get("p84"), of))
        elif kind == "error_ellipse":
            axes = unit(raw.get("unit"))
            uncertainty = ErrorEllipse(
                q(raw.get("major"), axes), q(raw.get("minor"), axes), q(raw.get("angle_deg"), u.deg)
            )
        else:
            raise ValueError(f"An uncertainty of an unknown kind: {kind!r}")
    limit = measurement.get("limit")
    if limit not in (None, "upper", "lower"):
        raise ValueError(f"An unknown limit: {limit!r}")
    return Measured(value * of, uncertainty, limit)


def sky_coord(position: Mapping[str, Any], **kwargs: Any) -> SkyCoord:
    """A position as an Astropy SkyCoord in ICRS, its `obstime` the position's epoch.

    ```python
    obj = astro.objects.get("Vega")
    sky_coord(obj["data"]["position"]).galactic
    ```

    The epoch is a Julian year, read in TT as Astropy reads one. Other keywords go to SkyCoord:
    give a distance, proper motions and a radial velocity, chosen from the object's
    measurements, to move it with `apply_space_motion`. A SkyCoord holds no uncertainties, so
    pass a Measured's `.value`. A position whose frame isn't ICRS raises.
    """
    from astropy.coordinates import SkyCoord
    from astropy.time import Time

    u = _units()
    frame = position.get("frame")
    if not isinstance(frame, str) or frame.upper() != "ICRS":
        raise ValueError(f"This position's frame is {'not stated' if frame is None else frame}, not ICRS")
    if position.get("unit") != "deg":
        raise ValueError(f"A position in {position.get('unit')} isn't one the API gives")
    for name, value in kwargs.items():
        if isinstance(value, Measured):
            raise TypeError(f"{name}: a SkyCoord holds no uncertainty; pass {name}.value")
    epoch = position.get("epoch")
    if epoch is not None and "obstime" not in kwargs:
        kwargs["obstime"] = Time(epoch, format="jyear", scale="tt")
    return SkyCoord(ra=position["ra"] * u.deg, dec=position["dec"] * u.deg, frame="icrs", **kwargs)
