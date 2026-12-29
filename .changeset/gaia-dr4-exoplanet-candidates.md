---
'@arcosmos/sdk': minor
'arcosmos': minor
---

Gaia DR4's exoplanet candidates: `exoplanets.candidates(query?)` pages through them, filtered by
method (astrometry, transits, radial velocities), flags, confirmation and distance;
`exoplanets.candidate(id)` gives one with its host and every solution behind it; and
`objects.exoplanetCandidates(identifier)` lists those around an object. The Python SDK has the
same methods: `exoplanets.candidates(**query)`, `exoplanets.candidate(id)` and
`objects.exoplanet_candidates(identifier)`. Their masses
are measurements in `M_jup`, a unit new to the API's list.
