# /// script
# requires-python = ">=3.11"
# dependencies = ["astropy>=6", "numpy>=2", "psycopg[binary]>=3.2"]
# ///
"""Measures real cool giants' and carbon stars' colors from their Gaia DR3 XP spectra.

The portraits color most stars from model spectra (build-star-colors.py), but the models
fail for two kinds of star, which are colored from real ones instead (spectral.ts):

- M giants cooler than about 3,600 K: the models turn back toward yellow there, while real
  giants keep their color to M5 and then deepen. M_GIANTS holds the median color of each
  type's Hipparcos giants within 250 pc (parallax over 4 mas, at 5 sigma), by SIMBAD's
  spectral type.
- Carbon stars, whose Hipparcos colors are often placeholders. CARBON_BY_BP_RP holds the
  median color of every Hipparcos carbon star with an XP spectrum, in bins of Gaia BP - RP,
  and CLASS_COLORS the medians of the cool and warm classes.

A star's color is its XP spectrum (336 to 1020 nm, flux-calibrated) seen through the CIE 1931
functions, as build-star-colors.py sees the models' (its `color`). Checked there: at the same
B-V, a K or early M giant's spectrum and its model differ by at most 0.03 in green.

BP - RP is the spectrum's own, through Gaia DR3's passbands (SVO's GAIA3.Gbp and GAIA3.Grp)
against CALSPEC's Vega. On 2026-12-14 it was within 0.01 of the archive's (the median of 68
carbon stars; the archive's TAP service timed out for the rest).

The stars come from the local database (SIMBAD and Hipparcos, as `pnpm ingest` loads them):
DATABASE_URL, else ingest/.env's. The spectra come from ESA's Gaia archive, 50 to a request.
Run from the repo root, with a directory to keep the downloads in (created if missing):

    uv run frontend/scripts/measure-xp-colors.py <download directory>

It prints the tables for spectral.ts. Each spectrum is downloaded once (about 37 KB).
"""

import csv
import importlib.util
import io
import os
import re
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import psycopg

ROOT = Path(__file__).resolve().parents[2]
XP = (
    "https://gea.esac.esa.int/data-server/data?RETRIEVAL_TYPE=XP_SAMPLED"
    "&DATA_STRUCTURE=DATAMODEL_STANDARD&FORMAT=CSV&RELEASE=Gaia+DR3&ID="
)
PASSBAND = "https://svo2.cab.inta-csic.es/theory/fps/getdata.php?format=ascii&id=GAIA/GAIA3.{}"

# build-star-colors.py's CIE colors, downloads and CALSPEC Vega.
_spec = importlib.util.spec_from_file_location("stars", Path(__file__).with_name("build-star-colors.py"))
stars = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(stars)

SQL = """
select h."HIP", b.main_id, b.sp_type, h."Plx", h."e_Plx",
  (select g.id from simbad.ident g where g.oidref = b.oid and g.namespace = 'gaia_dr3' limit 1)
from hipparcos.stars h
join simbad.ident i on i.normalized = 'hip ' || h."HIP"
join simbad.basic b on b.oid = i.oidref
where b.sp_type ~ '^(M[0-9]|C|N[0-9]|R[0-9])' and b.sp_type !~ '^CEMP'
"""
# An M giant of a whole type (M3/4 III counts as M3), luminosity class III or II-III.
M_GIANT = re.compile(r"^M([0-6])(?:[-/][0-9.]+)?\s*(?:II-III|III)")
# A carbon star, cool as the portraits' parser reads it (spectral.ts), else warm.
CARBON = re.compile(r"^(?:C|N[0-9]|R[0-9])")
COOL_CARBON = re.compile(r"^(?:C-N|N\d|C[4-9])")
BINS = np.arange(1.0, 4.01, 0.25)


def database_url() -> str:
    if url := os.environ.get("DATABASE_URL"):
        return url
    for line in (ROOT / "ingest" / ".env").read_text().splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"')
    sys.exit("Set DATABASE_URL, or put it in ingest/.env")


def sample() -> list[dict]:
    with psycopg.connect(database_url()) as conn, conn.cursor() as cur:
        cur.execute(SQL)
        rows = cur.fetchall()
    picked = []
    for hip, name, sp, plx, eplx, gaia in rows:
        if gaia is None:
            continue
        star = {"hip": hip, "name": name, "sp": sp, "gaia": gaia.split()[-1]}
        if (m := M_GIANT.match(sp)) and plx > 4 and plx > 5 * eplx:
            picked.append({**star, "kind": "giant", "subclass": int(m.group(1))})
        elif CARBON.match(sp):
            picked.append({**star, "kind": "carbon", "cool": bool(COOL_CARBON.match(sp))})
    return picked


def spectra(ids: list[str], folder: Path) -> dict[str, tuple[np.ndarray, np.ndarray]]:
    """Each source's XP spectrum (nm, W m^-2 nm^-1), downloading those not kept yet. A source
    the archive has none for is listed in missing.txt, and not asked for again."""
    kept = folder / "xp"
    kept.mkdir(parents=True, exist_ok=True)
    missing_file = kept / "missing.txt"
    missing = set(missing_file.read_text().split()) if missing_file.exists() else set()
    wanted = [i for i in ids if i not in missing and not (kept / f"{i}.csv").exists()]
    for k in range(0, len(wanted), 50):
        batch = wanted[k : k + 50]
        print(f"  XP spectra {k + 1} to {k + len(batch)} of {len(wanted)}", file=sys.stderr)
        with urllib.request.urlopen(XP + ",".join(batch), timeout=600) as response:
            data = response.read()
        texts = []
        if data[:2] == b"PK":
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                texts = [z.read(name).decode() for name in z.namelist()]
        else:
            texts = [data.decode()]
        got = set()
        for text in texts:
            rows = list(csv.DictReader(io.StringIO(text)))
            if rows:
                (kept / f"{rows[0]['source_id']}.csv").write_text(text)
                got.add(rows[0]["source_id"])
        missing |= set(batch) - got
        missing_file.write_text("\n".join(sorted(missing)))
        time.sleep(1)
    out = {}
    for i in ids:
        path = kept / f"{i}.csv"
        if path.exists():
            rows = list(csv.DictReader(io.StringIO(path.read_text())))
            if all(r["flux"] for r in rows):
                out[i] = (np.array([float(r["wavelength"]) for r in rows]), np.array([float(r["flux"]) for r in rows]))
    return out


class Gaia:
    """Synthetic Gaia BP and RP magnitudes on Vega's system."""

    def __init__(self, folder: Path, photometry):
        self.bands = {b: np.loadtxt(stars.fetch(PASSBAND.format(b), folder / f"GAIA3.{b}.dat")) for b in ("Gbp", "Grp")}
        self.vega = photometry.vega

    def counts(self, wave, flux, band):
        t = self.bands[band]
        return np.trapezoid(flux * np.interp(wave, t[:, 0], t[:, 1], left=0, right=0) * wave, wave)

    def bp_rp(self, nm, flux):
        wave, f = nm * 10, np.maximum(flux, 0) * 100  # Angstrom, erg s^-1 cm^-2 A^-1
        mag = {b: -2.5 * np.log10(self.counts(wave, f, b) / self.counts(*self.vega, b)) for b in self.bands}
        return mag["Gbp"] - mag["Grp"]


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    picked = sample()
    found = spectra([s["gaia"] for s in picked], folder)
    gaia = Gaia(folder, stars.Photometry(folder))
    for s in picked:
        if s["gaia"] in found:
            nm, flux = found[s["gaia"]]
            s["color"] = stars.color(nm * 10, np.maximum(flux, 0))
            s["bp_rp"] = gaia.bp_rp(nm, flux)
    measured = [s for s in picked if "color" in s]
    giants = [s for s in measured if s["kind"] == "giant"]
    carbon = [s for s in measured if s["kind"] == "carbon"]
    print(f"{len(measured)} of {len(picked)} stars have an XP spectrum: {len(giants)} M giants, {len(carbon)} carbon stars\n")

    print("M_GIANTS:")
    for sub in range(7):
        group = [s["color"] for s in giants if s["subclass"] == sub]
        g, b = np.median([c[1] for c in group]), np.median([c[2] for c in group])
        print(f"  {{ subclass: {sub}, green: {g:.3f}, blue: {b:.3f}, stars: {len(group)} }},")

    print("\nCARBON_BY_BP_RP ([BP - RP, green, blue]; bins of at least 5 stars):")
    for lo in BINS:
        group = [s["color"] for s in carbon if lo <= s["bp_rp"] < lo + 0.25]
        if len(group) < 5:
            continue
        g = [c[1] for c in group]
        print(
            f"  [{lo + 0.125:.3f}, {np.median(g):.3f}, {np.median([c[2] for c in group]):.3f}],"
            f"  // {len(group)} stars, green 16-84% {np.percentile(g, 16):.3f}-{np.percentile(g, 84):.3f}"
        )

    print("\nCLASS_COLORS:")
    for cool in (True, False):
        group = [s["color"] for s in carbon if s["cool"] == cool]
        g, b = np.median([c[1] for c in group]), np.median([c[2] for c in group])
        print(f"  {'cool' if cool else 'warm'} carbon: [1, {g:.3f}, {b:.3f}], {len(group)} stars")

    for s in carbon:
        if s["name"] in ("V* R Lep", "V* V Hya", "V* Y CVn", "V* T Lyr"):
            print(f"\n{s['name']}: green {s['color'][1]:.3f}, blue {s['color'][2]:.3f}, BP - RP {s['bp_rp']:.2f}", end="")
    print()


if __name__ == "__main__":
    main()
