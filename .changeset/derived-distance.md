---
'@arcosmos/sdk': minor
'arcosmos': minor
---

An object's `derived` values gain `distance`: its distance from the Sun in parsecs, from one
measurement, by the new methods `parallax` and `published_distance`. It is the distance its
radius was computed at, else the literature compilation's, SIMBAD's or the most precise usable
parallax, else a published distance. So `derived` can hold two values: find one by its
`quantity`, not its place. The Python SDK's types carry the same.
