---
'@arcosmos/sdk': minor
'arcosmos': minor
---

`exoplanets.all()` (`GET /exoplanets/all`): every planet of the NASA Exoplanet Archive's
composite table at once, as an Apache Arrow stream, with each value's errors, limit and whether
the archive calculated it. The Python SDK's `exoplanets.all()` gives the stream's bytes.
Measurements may now be written in `yr` and `W`: the Solar System compilation's orbital periods
and the Sun's nominal luminosity.
