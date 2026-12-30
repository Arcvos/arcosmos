# arcosmos

## 0.3.1

### Patch Changes

- Updated dependencies [346616c]
  - @arcosmos/sdk@0.3.1

## 0.3.0

### Minor Changes

- c14a649: `exoplanets.search()` can go by the star's own distance: `host_distance_min`, `host_distance_max`
  and `sort: 'host_distance'`, with each planet's `host_distance` in the answer. The API derives it for
  the star, from SIMBAD's parallax for most, and gives its uncertainty, method and inputs. The archive's
  `system_distance`, which `distance_min` and `distance_max` compare, is unchanged, and far off for some
  nearby stars: Lalande 21185 is at 5.68 pc there, against 2.55. `exoplanets.all()`'s stream gains four
  columns, last: `host_distance`, `host_distance_uncertainty`, `host_distance_method` and
  `host_distance_catalog`. The Python SDK has the same parameters and types.

### Patch Changes

- 076ed17: Docs: a `rate_limited` error can also mean that the caller's address sent too many keys that
  don't work. The Python SDK's types carry the same description.
- 87e6f7f: Docs: an object's `derived` field says that a radius is no longer computed from an estimated angular
  diameter for a star whose radius a paper publishes: read `radius` among its `measurements`. Nor is
  one computed from the diameters JMDC gives of Cruzalèbes et al. 2013, whose errors it copied too
  small, or from two their own paper doubts (beta Sagittae's and lambda Herculis's). The Python SDK's
  types carry the same description.
- Updated dependencies [076ed17]
- Updated dependencies [c14a649]
- Updated dependencies [87e6f7f]
  - @arcosmos/sdk@0.3.0

## 0.2.0

Not published by itself: these changes came out with 0.3.0.

### Minor Changes

- 55f56d7: An object's `derived` values gain `distance`: its distance from the Sun in parsecs, from one
  measurement, by the new methods `parallax` and `published_distance`. It is the distance its
  radius was computed at, else the literature compilation's, SIMBAD's or the most precise usable
  parallax, else a published distance. So `derived` can hold two values: find one by its
  `quantity`, not its place. The Python SDK's types carry the same.
- 4d6ecef: **Breaking:** `GET /stars/bright`'s `distance_from_sun` (`stars.bright()`) is now a `DerivedValue`,
  not a `Distance`: the star's object's distance, with its method and the measurement it came
  from, so a bright star is placed where its own page puts it. Its `value`, `unit` and
  `uncertainty` are read as before. Hipparcos's parallax is used only where nothing better leads
  (Betelgeuse's is now MacLeod et al. 2025's), and only at 5 sigma or better, so
  `distance_from_sun` and `photometry.gaia_estimate.absolute_g_mag` are null for a star without
  one. The absolute G is computed at that distance. Both SDKs' types say so.
- 7ee4bcd: `exoplanets.all()` (`GET /exoplanets/all`): every planet of the NASA Exoplanet Archive's
  composite table at once, as an Apache Arrow stream, with each value's errors, limit and whether
  the archive calculated it. The Python SDK's `exoplanets.all()` gives the stream's bytes.
  Measurements may now be written in `yr` and `W`: the Solar System compilation's orbital periods
  and the Sun's nominal luminosity.
- 1250c11: Gaia DR4's exoplanet candidates: `exoplanets.candidates(query?)` pages through them, filtered by
  method (astrometry, transits, radial velocities), flags, confirmation and distance;
  `exoplanets.candidate(id)` gives one with its host and every solution behind it; and
  `objects.exoplanetCandidates(identifier)` lists those around an object. The Python SDK has the
  same methods: `exoplanets.candidates(**query)`, `exoplanets.candidate(id)` and
  `objects.exoplanet_candidates(identifier)`. Their masses
  are measurements in `M_jup`, a unit new to the API's list.
- 299a29b: **Breaking:** `POST /sky/match`'s `moved.uncertainty` (`sky.match()`) is now
  `{ kind: 'symmetric', value, unit: 'mas' }`, as the API's other uncertainties give their kind,
  not a bare number of milliarcseconds. Read `moved.uncertainty.value` where you read
  `moved.uncertainty`. It is still null when SIMBAD lacks either error. Both SDKs' types say so.
- d5efa7c: `GET /stars/bright` (`stars.bright()`): the two stars whose Hipparcos magnitude is saturated,
  Sirius and Canopus (Hp below 0), take their estimated Gaia G from SIMBAD's V instead, by Gaia
  EDR3's G - V relation (Riello et al. 2021). Hipparcos's detector counted too few of their
  photons, so Sirius's Hp is about 0.37 mag too faint (Bohlin 2014), and its estimated G was
  −1.12 where it is now about −1.51. `gaia_estimate.g_mag.from` gains the value `v` for them, and
  `photometry.v_mag` gives the V used, with its paper and its SIMBAD record (null for every other
  star). The Python SDK's types carry the same field and descriptions.

### Patch Changes

- 10d2c1c: Docs: an object's `derived` field says that a radius is no longer computed from diameters a
  paper adopted rather than measured (Mennesson et al. 2014, in JMDC), nor from two that JMDC lists
  under the wrong star (nu Ceti's and nu Andromedae's). Algol, Fomalhaut and 16 other stars change.
  The Python SDK's types carry the same description.
- d307536: Docs, from the review of the API's contract: `GET /catalogs`, `GET /types`, `GET /account` and
  `GET /exoplanets/candidates/{id}` list the 400 they answer to a query parameter they don't take;
  the versioning policy says that the Arrow streams may gain columns and measurements new units;
  and `sky.match()`'s cost is given among the monthly quotas. A moved position's `uncertainty` is
  null when SIMBAD lacks either error, not when it gives one. The Python SDK's types carry the same
  descriptions.
- 8b065dc: Docs: an object's `derived` field says how a radius's inputs are chosen from the literature
  compilation: the first usable one its curators list, in an order of precedence (superseded
  values never lead, more direct methods and published papers first), not the most precise.
  The Python SDK's types carry the same description.
- cdcb5c7: An exoplanet candidate's `gaia_source` gains `dr3_matched_by`: how its `dr3_designation` was
  found, by ESA's cross-match (`dr3_neighbourhood`) or by the same source id confirmed by
  position and brightness (`same_source_id_and_position`). That second way is new. It links
  the hosts ESA's cross-match leaves out, many of them with an orbital solution, to their DR3
  sources. In `GET /objects`, the same link joins a Gaia DR4 source to the stored object of its
  DR3 counterpart. The field is typed in both the TypeScript and the Python SDK.
- c184ac2: Types: an API key, and each key in an account's usage, carry `connection`: the app it was
  made for when someone connected that app by signing in (as MCP clients can at `/mcp`), or null
  for a key created on the keys page. The Python SDK's `ApiKey` and `AccountKeyUsage` gain the
  same field.
- 98388c2: `names.complete()` (`GET /names`) completes the designations that serve as names,
  written out as people write them: `UY Scu` offers UY Scuti, `Eta Car` Eta Carinae. When the
  whole query names an object as `GET /objects/{identifier}` would resolve it, that object comes
  first, and look-alikes aren't offered. A completion's `match` gains the value `resolved`, for
  an object that only the whole query names (`HD 206936`). It's typed in both the TypeScript and
  the Python SDK.
- ba80d13: The README links the API reference at https://arcosmos.space/docs/api and the TypeScript guide,
  in place of the API's own Scalar page. Both SDKs' READMEs list the methods for every exoplanet as
  Arrow and for Gaia DR4's exoplanet candidates.
- Updated dependencies [10d2c1c]
- Updated dependencies [55f56d7]
- Updated dependencies [d307536]
- Updated dependencies [55f56d7]
- Updated dependencies [8b065dc]
- Updated dependencies [4d6ecef]
- Updated dependencies [7ee4bcd]
- Updated dependencies [1250c11]
- Updated dependencies [cdcb5c7]
- Updated dependencies [c184ac2]
- Updated dependencies [299a29b]
- Updated dependencies [98388c2]
- Updated dependencies [ba80d13]
- Updated dependencies [d5efa7c]
  - @arcosmos/sdk@0.2.0

## 0.1.0

### Minor Changes

- The first release.

### Patch Changes

- Updated dependencies
  - @arcosmos/sdk@0.1.0
