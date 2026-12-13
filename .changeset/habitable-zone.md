---
'@arcosmos/astronomy': minor
---

The habitable zone, by Kopparapu et al. 2014: `habitableZone(temperature, luminosity)` gives
each edge's starlight and distance (recent Venus, runaway greenhouse, maximum greenhouse, early
Mars), `habitableZoneFlux` the starlight alone, and `habitableZonePlace` where a planet's
starlight puts it. The runaway greenhouse takes the planet's mass (0.1, 1 or 5 Earth masses). A
star outside the fits' 2600 to 7200 K gets the nearest end's edges, and `clamped` says so.
