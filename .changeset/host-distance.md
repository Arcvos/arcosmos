---
'@arcosmos/sdk': minor
'arcosmos': minor
---

`exoplanets.search()` can go by the star's own distance: `host_distance_min`, `host_distance_max`
and `sort: 'host_distance'`, with each planet's `host_distance` in the answer. The API derives it for
the star, from SIMBAD's parallax for most, and gives its uncertainty, method and inputs. The archive's
`system_distance`, which `distance_min` and `distance_max` compare, is unchanged, and far off for some
nearby stars: Lalande 21185 is at 5.68 pc there, against 2.55. `exoplanets.all()`'s stream gains four
columns, last: `host_distance`, `host_distance_uncertainty`, `host_distance_method` and
`host_distance_catalog`. The Python SDK has the same parameters and types.
