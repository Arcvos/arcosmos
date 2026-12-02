# Astropy oracle

Generates `../test/fixtures/astropy.json`, the reference values the astronomy package's units and
quantities are tested against: SI factors and physical types, conversion factors, refused
conversions, logarithmic-unit conversions, uncertainty propagation (by the `uncertainties`
package) and constants, all computed by Astropy.

Cases are written in our unit syntax and translated to Astropy's in `to_astropy` (`ly` is
Astropy's `lyr`, `log10(X)` is `u.dex(X)`). Numbers are written in full, never rounded.

Regenerate from the repo root (uv installs Python and the dependencies):

```sh
uv run --project packages/astronomy/oracle python packages/astronomy/oracle/generate.py
```
