# /// script
# requires-python = ">=3.11"
# dependencies = ["astropy>=6", "numpy>=2"]
# ///
"""Builds the colors the star portraits are drawn in, from model spectra.

A star's color is its visible spectrum seen through the CIE 1931 color matching functions.
A blackbody is a poor stand-in for a cool star: the molecular bands of a K or M star dim its
blue and green, so it looks a deeper orange than a blackbody at its temperature, and the
bands depend on the star's surface gravity too. So the portraits take their colors from
PHOENIX-ACES model spectra (Husser et al. 2013, A&A 553, A6), at solar metallicity, for
three kinds of star: dwarfs, giants and supergiants.

Each kind has a gravity at each temperature (GRAVITY), from real stars, since a cool star's
color depends on it: at 4,400 K a model's B-V is 1.46 at log g 0 and 1.19 at log g 2, as
lower gravity strengthens the metal lines and molecular bands that dim its blue. The script
prints how much a change of 0.5 in log g moves each kind's colors.

Run from the repo root, with a directory to keep the downloads in (created if missing):

    uv run frontend/scripts/build-star-colors.py <download directory>

It downloads each spectrum once (about 230, 6 MB each), and writes
frontend/src/components/apps/portrait/model-colors.ts, to format with `npx vp fmt` in
frontend/. It also checks the models against real
stars: the synthetic B-V and V-I of the Sun, Arcturus, Aldebaran and Betelgeuse, through Bessell's
(1990) passbands and against CALSPEC's Vega, beside their measured colors.
"""

import sys
import urllib.request
from pathlib import Path

import numpy as np
from astropy.io import fits

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend" / "src" / "components" / "apps" / "portrait" / "model-colors.ts"
PHOENIX = "https://phoenix.astro.physik.uni-goettingen.de/data/HiResFITS"
LIBRARY = "PHOENIX-ACES-AGSS-COND-2011"
BESSELL = "http://svo2.cab.inta-csic.es/theory/fps/getdata.php?format=ascii&id=Generic/Bessell.{}"
VEGA = "https://archive.stsci.edu/hlsps/reference-atlases/cdbs/current_calspec/alpha_lyr_stis_012.fits"

# The grid's temperatures: every 100 K to 4,000 K, where molecular bands change fastest,
# then every 200 K to 7,000 K and every 400 K to 12,000 K, its hottest. (The grid itself
# steps 100 K to 7,000 K and 200 K above.)
TEMPERATURES = [*range(2300, 4000, 100), *range(4000, 7000, 200), *range(7000, 12000, 400), 12000]

# The lowest log g the grid has at each temperature, from its file list.
LOWEST = [(5600, 0.0), (5900, 0.5), (8200, 1.0), (9200, 1.5), (12000, 2.0)]


def lowest_gravity(teff: float) -> float:
    return next(g for top, g in LOWEST if teff <= top)


def along(anchors: list[tuple[float, float]], x: float) -> float:
    """Linear between anchors, held at the ends."""
    if x <= anchors[0][0]:
        return anchors[0][1]
    for (x0, y0), (x1, y1) in zip(anchors, anchors[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return anchors[-1][1]


# Giants: through the Gaia FGK benchmark giants of about solar metallicity, by their
# fundamental temperatures and gravities (Heiter et al. 2015, A&A 582, A49, Table 10):
# psi Phe (uncertain there), alpha Cet and gamma Sge, alpha Tau, mu Leo and HD 107328, and
# beta Gem, epsilon Vir and xi Hya, a pair or three averaged where their temperatures meet.
GIANTS = [(3472, 0.51), (3802, 0.87), (3927, 1.11), (4485, 2.30), (4962, 2.85)]

# Dwarfs: 4.5. The benchmark dwarfs have 4.0 (F) to 4.67 (late K), and 0.5 in log g moves a
# dwarf's color little (printed below).
DWARF = 4.5


# Supergiants: Levesque et al. (2005, Table 4) fit most M supergiants with log g 0 and K
# supergiants with 0.5 to 1. Hotter, the curve is a choice, not a fit: it climbs to 2 by
# 6,600 K and stays, since the grid has nothing below 2 above 9,200 K. Its lowest models sit
# at the limit of a stable atmosphere, and from 5,000 to 6,200 K their colors break from the
# trend (at 6,200 K, B-V 0.41 at log g 1.5 against 0.50 at 2 to 3), so it keeps above them.
SUPERGIANTS = [(3800, 0.0), (4100, 0.5), (5400, 1.0), (6000, 1.5), (6600, 2.0)]


GRAVITY = {
    "dwarf": lambda teff: DWARF,
    "giant": lambda teff: along(GIANTS, teff),
    "supergiant": lambda teff: along(SUPERGIANTS, teff),
}


def fetch(url: str, path: Path) -> Path:
    if not path.exists():
        print(f"Downloading {path.name}")
        request = urllib.request.Request(url, headers={"User-Agent": "arcosmos-build-star-colors"})
        with urllib.request.urlopen(request, timeout=300) as response:
            data = response.read()
        path.write_bytes(data)
    return path


def spectrum_name(teff: int, logg: float) -> str:
    return f"lte{teff:05d}-{logg:.2f}-0.0.{LIBRARY}-HiRes.fits"


class Library:
    def __init__(self, folder: Path):
        self.folder = folder
        wave = fits.getdata(fetch(f"{PHOENIX}/WAVE_{LIBRARY}.fits", folder / "WAVE.fits"))
        self.keep = (wave > 3000) & (wave < 10000)
        self.wave = wave[self.keep].astype(float)  # Angstrom, in vacuum

    def grid(self, teff: int, logg: float) -> np.ndarray:
        name = spectrum_name(teff, logg)
        path = fetch(f"{PHOENIX}/{LIBRARY}/Z-0.0/{name}", self.folder / name)
        return fits.getdata(path)[self.keep].astype(float)

    def flux(self, teff: float, logg: float) -> np.ndarray:
        """A spectrum anywhere in the grid, linear between its nodes in temperature and log g."""
        step = 100 if teff <= 7000 else 200
        lo_t = int(teff // step * step)
        w = (teff - lo_t) / step
        ts = [(lo_t, 1.0)] if w == 0 else [(lo_t, 1 - w), (lo_t + step, w)]
        lo_g = np.floor(logg * 2) / 2
        v = (logg - lo_g) / 0.5
        gs = [(lo_g, 1.0)] if v == 0 else [(lo_g, 1 - v), (lo_g + 0.5, v)]
        return sum(wt * wg * self.grid(t, g) for t, wt in ts for g, wg in gs)


def lobe(nm, peak, below, above):
    t = (nm - peak) / np.where(nm < peak, below, above)
    return np.exp(-0.5 * t * t)


def matching(nm):
    """The CIE 1931 2-degree functions as Wyman, Sloan & Shirley's (2013) fit, as spectral.ts."""
    x = (
        1.056 * lobe(nm, 599.8, 37.9, 31.0)
        + 0.362 * lobe(nm, 442.0, 16.0, 26.7)
        - 0.065 * lobe(nm, 501.1, 20.4, 26.2)
    )
    y = 0.821 * lobe(nm, 568.8, 46.9, 40.5) + 0.286 * lobe(nm, 530.9, 16.3, 31.1)
    z = 1.217 * lobe(nm, 437.0, 11.8, 36.0) + 0.681 * lobe(nm, 459.0, 26.0, 13.8)
    return x, y, z


def color(wave: np.ndarray, flux: np.ndarray) -> list[float]:
    """Linear sRGB (D65), negative channels clipped and the brightest scaled to 1."""
    nm = wave / 10
    sel = (nm >= 360) & (nm <= 830)
    X, Y, Z = (np.trapezoid(flux[sel] * m, nm[sel]) for m in matching(nm[sel]))
    X, Z = X / Y, Z / Y
    rgb = np.maximum(
        [
            3.2406 * X - 1.5372 - 0.4986 * Z,
            -0.9689 * X + 1.8758 + 0.0415 * Z,
            0.0557 * X - 0.204 + 1.057 * Z,
        ],
        0,
    )
    return (rgb / rgb.max()).tolist()


class Photometry:
    """Synthetic Johnson B, V and Cousins I magnitudes on Vega's system (Vega 0 in each color)."""

    def __init__(self, folder: Path):
        self.bands = {}
        for band in "BVI":
            path = fetch(BESSELL.format(band), folder / f"Bessell.{band}.dat")
            table = np.loadtxt(path)
            self.bands[band] = (table[:, 0], table[:, 1])
        vega = fits.getdata(fetch(VEGA, folder / "alpha_lyr_stis_012.fits"))
        self.vega = (vega["WAVELENGTH"].astype(float), vega["FLUX"].astype(float))

    def counts(self, wave, flux, band):
        bw, bs = self.bands[band]
        return np.trapezoid(flux * np.interp(wave, bw, bs, left=0, right=0) * wave, wave)

    def mag(self, wave, flux, band):
        return -2.5 * np.log10(self.counts(wave, flux, band) / self.counts(*self.vega, band))

    def colors(self, wave, flux):
        b, v, i = (self.mag(wave, flux, band) for band in "BVI")
        return b - v, v - i


# Stars whose measured colors check the models, at their own temperature and gravity:
# (name, temperature, log g, B-V, V-I, source of the colors). Temperatures and gravities are
# Heiter et al.'s (2015, Table 10) but Betelgeuse's (Levesque et al. 2005).
CHECKS = [
    ("Sun", 5772, 4.44, 0.653, 0.702, "Ramirez et al. 2012, from solar twins"),
    ("Arcturus", 4286, 1.64, 1.239, 1.22, "Hipparcos, 11 pc; [Fe/H] -0.5, so bluer than a solar model"),
    ("Aldebaran", 3927, 1.11, 1.538, 1.67, "Hipparcos, 20 pc"),
    ("Betelgeuse", 3690, 0.0, 1.71, None, "Hipparcos B-V 1.85 less A_V 0.62 / 4.4 (Levesque et al. 2005)"),
]

# And as the portraits draw them, by each kind's gravity at the temperature they take.
DRAWN = [
    ("the Sun", "dwarf", 5772),
    ("Arcturus, from K1.5 III", "giant", 4487),
    ("Aldebaran, from K5 III", "giant", 3902),
    ("Betelgeuse", "supergiant", 3690),
]


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    library = Library(folder)

    for kind, gravity in GRAVITY.items():
        low = [t for t in TEMPERATURES if gravity(t) < lowest_gravity(t)]
        if low:
            sys.exit(f"{kind}: the grid has no log g that low at {low}")

    photometry = Photometry(folder)
    table, bvs = {}, {}
    for kind, gravity in GRAVITY.items():
        fluxes = [library.flux(t, gravity(t)) for t in TEMPERATURES]
        table[kind] = [color(library.wave, flux) for flux in fluxes]
        bvs[kind] = [photometry.colors(library.wave, flux)[0] for flux in fluxes]

    print("\nHow much 0.5 in log g moves a color (largest linear channel):")
    for kind, gravity in GRAVITY.items():
        worst = (0.0, 0, 0.0)
        for t in TEMPERATURES[::4]:
            g = gravity(t)
            other = g + 0.5 if g + 0.5 <= 6 else g - 0.5
            change = max(abs(a - b) for a, b in zip(color(library.wave, library.flux(t, g)),
                                                    color(library.wave, library.flux(t, other))))
            worst = max(worst, (change, t, other))
        print(f"  {kind}: at most {worst[0]:.3f}, at {worst[1]} K (log g {gravity(worst[1])} to {worst[2]})")

    checks = []
    print("\nThe models against real stars:")
    for name, teff, logg, bv, vi, source in CHECKS:
        model_bv, model_vi = photometry.colors(library.wave, library.flux(teff, logg))
        measured = f"B-V {bv:.3f}" + (f", V-I {vi:.3f}" if vi is not None else "")
        line = f"{name} ({teff:,} K, log g {logg}): model B-V {model_bv:.2f}, V-I {model_vi:.2f}; measured {measured}"
        checks.append((line, source))
        print(f"  {line} ({source})")
    print("\nAs the portraits draw them:")
    for name, kind, teff in DRAWN:
        g = GRAVITY[kind](teff)
        model_bv, model_vi = photometry.colors(library.wave, library.flux(teff, g))
        print(f"  {name}: {kind} at {teff} K, log g {g:.2f}: B-V {model_bv:.2f}, V-I {model_vi:.2f}")

    def rows(kind: str) -> str:
        return "\n".join(f"    [{', '.join(f'{c:.4f}' for c in rgb)}]," for rgb in table[kind])

    def colors(kind: str) -> str:
        return ", ".join(f"{bv:.3f}" for bv in bvs[kind])

    def gravities(kind: str) -> str:
        return ", ".join(f"{round(GRAVITY[kind](t), 2):g}" for t in TEMPERATURES)

    check_lines = "\n".join(f" * - {line}\n *   ({source})" for line, source in checks)
    OUT.write_text(
        f"""// Generated by frontend/scripts/build-star-colors.py: don't edit by hand.

/**
 * The colors of PHOENIX-ACES model spectra (Husser et al. 2013, A&A 553, A6; solar
 * metallicity) seen through the CIE 1931 color matching functions, as linear sRGB with the
 * brightest channel 1, for dwarfs, giants and supergiants at each temperature. Checked
 * against real stars' colors (synthetic Johnson B-V and Cousins V-I):
{check_lines}
 */
export const MODEL_COLORS = {{
  /** Kelvin. */
  temperatures: [{", ".join(str(t) for t in TEMPERATURES)}],
  /** The log g each kind's spectrum has at each temperature. */
  gravity: {{
    dwarf: [{gravities("dwarf")}],
    giant: [{gravities("giant")}],
    supergiant: [{gravities("supergiant")}],
  }},
  /** Each kind's B-V at each temperature: synthetic Johnson B and V, Vega 0. */
  bv: {{
    dwarf: [{colors("dwarf")}],
    giant: [{colors("giant")}],
    supergiant: [{colors("supergiant")}],
  }},
  dwarf: [
{rows("dwarf")}
  ],
  giant: [
{rows("giant")}
  ],
  supergiant: [
{rows("supergiant")}
  ],
}} as const;
""",
        encoding="utf-8",
    )
    print(f"\nWrote {OUT.relative_to(ROOT)}. Format it: npx vp fmt {OUT.relative_to(ROOT / 'frontend').as_posix()}")


if __name__ == "__main__":
    main()
