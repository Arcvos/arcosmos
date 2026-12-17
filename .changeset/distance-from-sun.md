---
'@arcosmos/sdk': minor
'arcosmos': minor
---

An object's `derived` values gain `distance`: its distance from the Sun in parsecs, from one
measurement, by the new methods `parallax` and `published_distance`. It is the distance its
radius was computed at, else the literature compilation's, SIMBAD's or the most precise usable
parallax, else a published distance.

Breaking: `GET /stars/bright`'s `distance_from_sun` (`stars.bright()`) is now a `DerivedValue`,
not a `Distance`: the star's object's distance, with its method and the measurement it came
from, so a bright star is placed where its own page puts it. Hipparcos's parallax is used only
where nothing better leads (Betelgeuse's is now MacLeod et al. 2025's), and only at 5 sigma or
better, so `distance_from_sun` and `photometry.gaia_estimate.absolute_g_mag` are null for a star
without one. The absolute G is computed at that distance. Both SDKs' types say so.
