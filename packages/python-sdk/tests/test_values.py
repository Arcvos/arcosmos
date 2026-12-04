"""quantity(), sky_coord() and unit(): the API's values as Astropy's types."""

from __future__ import annotations

from typing import Any

import astropy.units as u
import pytest
from astropy.coordinates import Distance, SkyCoord
from astropy.time import Time

from arcosmos import Asymmetric, ErrorEllipse, Measured, Percentiles, Symmetric, quantity, sky_coord, unit
from arcosmos.types import Measurement, Position

SOURCE: Any = {"catalog": "gaia-dr3", "release": "DR3", "record": "5853498713190525696"}

# Proxima Centauri's parallax and position as GET /objects/{identifier} gives them (Gaia DR3).
PARALLAX: Measurement = {
    "quantity": "parallax",
    "value": 768.0665391873573,
    "unit": "mas",
    "uncertainty": {"kind": "symmetric", "value": 0.04990433},
    "source": SOURCE,
}
POSITION: Position = {
    "ra": 217.39232147200883,
    "dec": -62.67607511676666,
    "unit": "deg",
    "frame": "ICRS",
    "epoch": 2016,
    "uncertainty": None,
    "source": SOURCE,
}


class TestUnit:
    # Every unit the API's measurements are written in (the Measurement schema's `unit`), and
    # those its parameters take.
    @pytest.mark.parametrize(
        ("text", "expected"),
        [
            ("deg", u.deg),
            ("arcmin", u.arcmin),
            ("arcsec", u.arcsec),
            ("mas", u.mas),
            ("mas/yr", u.mas / u.yr),
            ("km/s", u.km / u.s),
            ("km", u.km),
            ("pc", u.pc),
            ("kpc", u.kpc),
            ("ly", u.lyr),
            ("AU", u.AU),
            ("d", u.day),
            ("Gyr", u.Gyr),
            ("K", u.K),
            ("R_earth", u.R_earth),
            ("M_earth", u.M_earth),
            ("R_sun", u.R_sun),
            ("M_sun", u.M_sun),
            ("L_sun", u.L_sun),
            (None, u.dimensionless_unscaled),
        ],
    )
    def test_reads_the_apis_units(self, text: str | None, expected: u.UnitBase) -> None:
        assert unit(text) == expected

    def test_reads_logarithmic_units(self) -> None:
        assert unit("mag") == u.mag
        assert unit("dex") == u.dex
        assert unit("log10(L_sun)") == u.dex(u.L_sun)
        assert unit("log10(cm/s^2)") == u.dex(u.cm / u.s**2)

    def test_defines_earths_insolation(self) -> None:
        assert (1 * unit("S_earth")).to(u.W / u.m**2).value == pytest.approx(1361)

    def test_refuses_a_unit_it_does_not_know(self) -> None:
        with pytest.raises(ValueError):
            unit("furlongs_per_fortnight")


class TestQuantity:
    def test_keeps_the_value_unit_and_uncertainty(self) -> None:
        p = quantity(PARALLAX)
        assert (p.value.value, p.value.unit, p.limit) == (768.0665391873573, u.mas, None)
        assert p.sigma is not None and p.sigma.value == 0.04990433 and p.sigma.unit == u.mas

    def test_converts_the_error_with_the_value(self) -> None:
        p = quantity(PARALLAX).to("arcsec")
        assert p.value.value == pytest.approx(0.7680665391873573, rel=1e-15)
        assert p.sigma is not None and p.sigma.to_value(u.arcsec) == pytest.approx(4.990433e-5, rel=1e-15)
        with pytest.raises(u.UnitConversionError):
            quantity(PARALLAX).to("pc")

    def test_keeps_asymmetric_errors_and_limits(self) -> None:
        radius = quantity(
            {"value": 1.2, "unit": "R_earth", "uncertainty": {"kind": "asymmetric", "plus": 0.2, "minus": -0.1},
             "limit": "upper"}
        )
        assert radius == Measured(1.2 * u.R_earth, Asymmetric(0.2 * u.R_earth, -0.1 * u.R_earth), "upper")
        assert radius.sigma is None
        assert str(radius) == "< 1.2 +0.2 -0.1 earthRad"

    def test_keeps_percentiles_in_the_values_unit(self) -> None:
        teff = quantity(
            {"value": 3000.0, "unit": "K", "uncertainty": {"kind": "percentiles", "p16": 2950.0, "p84": 3100.0}}
        )
        assert teff.uncertainty == Percentiles(2950 * u.K, 3100 * u.K)

    def test_keeps_a_logarithmic_value_and_its_error_in_dex(self) -> None:
        logg = quantity({"value": 5.2, "unit": "log10(cm/s^2)", "uncertainty": {"kind": "symmetric", "value": 0.1}})
        assert logg.value.physical.to_value(u.cm / u.s**2) == pytest.approx(10**5.2)
        assert logg.uncertainty == Symmetric(0.1 * u.dex)
        assert logg.to("log10(cm/s^2)") is logg
        with pytest.raises(ValueError, match="logarithmic"):
            logg.to("m/s^2")

    def test_keeps_a_proper_motions_error_ellipse(self) -> None:
        # SIMBAD's proper motion of Proxima Centauri, as GET /objects/{identifier} gives it.
        pm_ra = quantity(
            {"value": -3781.741, "unit": "mas/yr", "uncertainty": {
                "kind": "error_ellipse", "major": 1.5, "minor": 1.2, "angle_deg": 90, "unit": "mas/yr"}}
        )  # fmt: skip
        mas_yr = u.mas / u.yr
        assert pm_ra.uncertainty == ErrorEllipse(1.5 * mas_yr, 1.2 * mas_yr, 90 * u.deg)
        assert pm_ra.sigma is None
        converted = pm_ra.to("arcsec/yr").uncertainty
        assert isinstance(converted, ErrorEllipse) and converted.major is not None
        assert converted.major.to_value(u.arcsec / u.yr) == pytest.approx(0.0015)
        assert str(pm_ra) == "-3781.741 (error ellipse 1.5 × 1.2 at 90.0 deg) mas / yr"

    def test_refuses_a_label_and_a_position(self) -> None:
        with pytest.raises(TypeError, match="label"):
            quantity({"value": "M5.5Ve", "unit": None})
        with pytest.raises(TypeError, match="sky_coord"):
            quantity(POSITION)


class TestSkyCoord:
    def test_is_the_position_in_icrs_at_its_epoch(self) -> None:
        c = sky_coord(POSITION)
        assert c.frame.name == "icrs"
        assert (c.ra.deg, c.dec.deg) == pytest.approx((POSITION["ra"], POSITION["dec"]), abs=1e-12)
        assert (c.obstime.scale, c.obstime.jyear) == ("tt", 2016)

    def test_turns_to_other_frames_as_astropy_does(self) -> None:
        expected = SkyCoord(ra=POSITION["ra"] * u.deg, dec=POSITION["dec"] * u.deg).galactic
        galactic = sky_coord(POSITION).galactic
        assert (galactic.l.deg, galactic.b.deg) == (expected.l.deg, expected.b.deg)

    def test_takes_a_motion_to_move_the_star(self) -> None:
        motion = {
            "pm_ra_cosdec": -3781.741 * u.mas / u.yr,
            "pm_dec": 769.465 * u.mas / u.yr,
            "distance": Distance(parallax=quantity(PARALLAX).value),
            "radial_velocity": -21.94 * u.km / u.s,
        }
        later = sky_coord(POSITION, **motion).apply_space_motion(new_obstime=Time("J2026", scale="tt"))
        assert later.dec.deg - POSITION["dec"] == pytest.approx(769.465 * 10 / 3.6e6, abs=1e-5)

    def test_refuses_a_measured_value_as_a_motion(self) -> None:
        with pytest.raises(TypeError, match="distance.value"):
            sky_coord(POSITION, distance=quantity(PARALLAX))

    def test_has_no_obstime_when_the_epoch_is_not_stated(self) -> None:
        assert sky_coord({**POSITION, "epoch": None}).obstime is None

    def test_refuses_a_frame_that_is_not_icrs_or_none(self) -> None:
        with pytest.raises(ValueError, match="FK4, not ICRS"):
            sky_coord({**POSITION, "frame": "FK4"})
        with pytest.raises(ValueError, match="not stated"):
            sky_coord({**POSITION, "frame": None})
