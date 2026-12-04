# Astropy oracle

Generates the reference values the TypeScript packages are tested against, computed by Astropy
and pyerfa. Numbers are written in full, never rounded, and random cases come from seeded
generators, so a fixture only changes when its script or a library version does.

| Script | Writes | What |
| --- | --- | --- |
| `generate.py` | `../test/fixtures/astropy.json` | Units and quantities: SI factors and physical types, conversion factors, refused conversions, logarithmic-unit conversions, uncertainty propagation (by the `uncertainties` package) and constants |
| `generate_coords.py` | `../test/fixtures/astropy-coords.json` | Coordinates and angles: ICRS to Galactic (Astropy's and ERFA's), Supergalactic, FK5 and the barycentric mean ecliptic at several equinoxes, and back; separations and position angles; `Angle` parsing (and refusals) and `to_string` formatting |
| `generate_time.py` | `../test/fixtures/astropy-time.json` | `Time`: each instant in UTC, TAI, TT, TDB, TCG and TCB (jd1, jd2 and ISO), every input and output format at every precision, string parsing (and refusals), and arithmetic and differences across leap seconds. Offline: ERFA's built-in leap seconds, no IERS table |
| `generate_erfa.py` | `../../erfa/test/fixtures/pyerfa.json` | pyerfa's outputs for about 20 input sets per function of `@arcosmos/erfa` |

`generate.py` writes cases in our unit syntax and translates them to Astropy's in `to_astropy`
(`ly` is Astropy's `lyr`, `log10(X)` is `u.dex(X)`). Each fixture's `meta` block gives the
versions, the command, and how its values were computed.

Regenerate from the repo root (uv installs Python and the dependencies):

```sh
uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate.py
uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate_coords.py
uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate_time.py
uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate_erfa.py
```
