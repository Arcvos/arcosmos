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
    `log10(X)` is `dex(X)`, `mag` and `dex` are Astropy's logarithmic units, and `S_earth`
    (Earth's insolation) is defined here, as 1361 W/m^2. None (a dimensionless value) is
    dimensionless.
    """
    u = _units()
    if text is None or text == "":
        return u.dimensionless_unscaled
    log = re.fullmatch(r"log10\((.+)\)", text)
    if log:
        return u.dex(unit(log.group(1)))
    special = {"mag": u.mag, "dex": u.dex, "ly": u.lyr, "S_earth": _s_earth()}
    if text in special:
        return special[text]
    return u.Unit(text.replace("^", "**"), parse_strict="raise")


def _is_function_unit(value: Any) -> bool:
    return hasattr(value, "function_unit")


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
        """The measurement in another unit of the same kind, its errors converted with it.

        Only between linear units: an error in mag or dex can't follow the value into a linear
        unit, where it would no longer be symmetric. Convert `value` yourself for that.
        """
        u = _units()
        goal = unit(target) if isinstance(target, str) else u.Unit(target)
        if _is_function_unit(self.value.unit) or _is_function_unit(goal):
            if self.value.unit == goal:
                return self
            raise ValueError(
                f"{self.value.unit} to {goal}: an uncertainty can't follow a value through a logarithmic unit; "
                "convert .value yourself"
            )
        u_ = self.uncertainty
        converted: Uncertainty | None
        if isinstance(u_, Symmetric):
            converted = Symmetric(u_.sigma.to(goal))
        elif isinstance(u_, Asymmetric):
            converted = Asymmetric(
                None if u_.plus is None else u_.plus.to(goal), None if u_.minus is None else u_.minus.to(goal)
            )
        elif isinstance(u_, Percentiles):
            converted = Percentiles(
                None if u_.p16 is None else u_.p16.to(goal), None if u_.p84 is None else u_.p84.to(goal)
            )
        elif isinstance(u_, ErrorEllipse):
            converted = ErrorEllipse(
                None if u_.major is None else u_.major.to(goal),
                None if u_.minor is None else u_.minor.to(goal),
                u_.angle,
            )
        else:
            converted = None
        return Measured(self.value.to(goal), converted, self.limit)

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
