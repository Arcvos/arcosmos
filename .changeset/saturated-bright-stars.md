---
'@arcosmos/sdk': minor
'arcosmos': minor
---

`GET /stars/bright` (`stars.bright()`): the two stars whose Hipparcos magnitude is saturated,
Sirius and Canopus (Hp below 0), take their estimated Gaia G from SIMBAD's V instead, by Gaia
EDR3's G - V relation (Riello et al. 2021). Hipparcos's detector counted too few of their
photons, so Sirius's Hp is about 0.37 mag too faint (Bohlin 2014), and its estimated G was
−1.12 where it is now about −1.51. `gaia_estimate.g_mag.from` gains the value `v` for them, and
`photometry.v_mag` gives the V used, with its paper and its SIMBAD record (null for every other
star). The Python SDK's types carry the same field and descriptions.
