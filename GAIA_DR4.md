# Gaia DR4

How Arcosmos ingests Gaia DR4, what it takes from the release, and how the API and apps use
it. Researched, measured and decided on 2026-12-02, the day DR4 was published. Where this
disagrees with the code, the code wins; update this file with it.

## The release in brief

- **Published 2026-12-02**: 66 months of observations (25 July 2014 to 20 January 2020),
  about 400 TB in all, nearly all of it per-observation (epoch) data.
- **`gaia_source` has 2,000,033,276 sources**: those with "high-quality astrometry and
  high-quality photometry from at least one module". Its values are consolidated: for each
  source ESA chose the best-suited model, which may be a binary orbit rather than the
  single-star solution. The `*_origin` columns say which module each value came from.
- **The `all_source_*` tables hold 2,793,009,568 sources**, every one processed. The ~793
  million outside `gaia_source` are mostly faint (median raw G 22.1 in a sample), have a
  position only or none, and most carry a `spurious_class`. We don't take them.
- **Positions are ICRS at J2017.5** (DR3: J2016.0).
- **The source list is independent of DR3's.** A DR4 `source_id` can name a different star
  than the same number in DR3. `dr3_neighbourhood` (2,448,832,159 rows) links them.
- **License: CC BY-NC 3.0 IGO.** ESA's terms require authorisation before any use that
  "directly or indirectly generates a financial gain" (`data.licences@esa.int`), which the
  paid API is. The same applies to DR3 and probably Hipparcos. Credit: "ESA/Gaia/DPAC". Not
  yet requested as of 2026-12-02.

## What we take

| Data | From | Rows | Where it goes |
| --- | --- | --- | --- |
| Core tiles: 44 columns | `gaia_source`, `dr3_neighbourhood` | 2,000,033,276 | R2, `catalogs/gaia/dr4/<build>/` |
| Companion tiles: 56 columns | `ap_xp`, `gaia_source`, `all_source_flags` | the same, row for row | R2, `catalogs/gaia/dr4-ap/<build>/` |
| Exoplanet candidates and their solutions | `gaia_exoplanet_candidates`, NSS and transit tables | 9,595 candidates | PostgreSQL, schema `gaia_dr4_candidates` |

**Not taken:** sources outside `gaia_source`; epoch data and spectra (the archive serves them
through DataLink); non-single-star solutions beyond the candidates' (later, if wanted); the
other `ap_*` tables, except as `gaia_source` copies ESA's preferred values from them.

## Where it comes from

ESA's bulk repository, `https://cdn.gea.esac.esa.int/Gaia/gdr4/`, served by CDN77. The build
reads only these files and never the archive's TAP service, which refused anonymous queries
on release day (HTTP 429, a cap of 50 queued jobs per user).

- **Format:** VOParquet (Parquet with VOTable metadata in the footer), written by
  parquet-mr with ZSTD, row groups of about 416,000 rows, files capped at 1,016,949 rows.
- **Listing:** the CDN serves files but not listings. The bucket behind it lists them, with
  sizes and ETags: `https://gaia-dr4.eu-1.cdn77-storage.com/?prefix=Gaia/gdr4/<folder>/`
  (S3 ListObjects, paged with `marker`). Each folder also has `_MD5SUM.txt` and
  `_data_file_sizes.txt`; the root has `_catalogue_sizes.txt`, `_readme.txt` and
  `_license.txt`.
- **Pinned reads:** both hosts answer ranged GETs and honour `If-Match` on the listing's ETag
  (412 when the file changed), so a build reads one version of each file. ETags are
  multipart hashes, not the MD5s.
- **Folders used:** `GaiaSource/`, `Cross_match/Dr3Neighbourhood/`,
  `Astrophysical_parameters/ApXp/`, `All-source/AllSourceFlags/`, and for the candidates
  `Performance_verification/`, `Non-single_stars/` and `Variability/VariPlanetaryTransit/`.
- **Partitioning:** `data/region=<R>/sector_001/<Table>_<R>_001_00N.parquet`. A region `R` is
  a HEALPix pixel: a hexadecimal base pixel (0 to B) and one digit 0 to 3 per level below it,
  so its order is `len(R) - 1`. 1,788 regions at orders 2 to 6, at most 3.5 million sources
  each. `GaiaSource` is 2,812 files, 580.7 GB.
- **Rows are grouped and sorted by `source_id`**, whose bits above 35 hold the order-12 pixel
  where the source was first detected. Every sampled row's id pixel lay in its file's region,
  but 0.0003% to 0.006% of rows sit outside it by position.
- **Speeds measured:** 51 MB/s for one download from the CDN, 26 to 38 MB/s from the bucket,
  about 43 MB/s for three in parallel.

## Layout on R2

Both builds use DR3's layout ([ARCHITECTURE_PROPOSAL.md](ARCHITECTURE_PROPOSAL.md) section
7.2), so [the Worker's reader](api/src/gaia/catalog.ts) reads them unchanged.

- **One tile per ESA region**, written as a HATS partition:
  `dataset/Norder=k/Dir=d/Npix=p.parquet`, with `partition_info.csv` and `metadata.json` at
  the build's root, written last.
- **Every row lies in the tile its position falls in.** The build moves the few rows whose
  position lies outside their region (strays) to the tile that holds it.
- **Rows are sorted by `_healpix_29`**: ESA's `healpix29`, renamed. It equalled
  cdshealpix(ra, dec, 29) on all 60,000 rows checked.
- **25,000-row groups, Snappy**, BYTE_STREAM_SPLIT for floating-point columns,
  DELTA_BINARY_PACKED for `source_id` and `_healpix_29`, dictionaries for text columns.
- **The companion is aligned with the core:** the same tiles, the same rows in the same
  order, the same row groups. Row `i` of a companion tile is row `i` of its core tile, so a
  reader that has located a source in the core reads the same (tile, group, index) from the
  companion. The companion keeps `source_id` so a reader can check the two agree.
- **A published build never changes.** DR3's `catalogs/gaia/dr3/v2` stays as it is.

## Core columns

44 columns, 133.5 bytes per source, 267 GB in build `v1`.

| Columns | Notes |
| --- | --- |
| `source_id` | The DR4 id. Never compare it with a DR3 id; use `dr3_source_id`. |
| `ra`, `dec`, `ra_error`, `dec_error` | ICRS at J2017.5. |
| `parallax`, `parallax_error` | As published, before the zero-point correction (below). |
| `pmra`, `pmra_error`, `pmdec`, `pmdec_error` | |
| the 10 correlations among ra, dec, parallax, pmra, pmdec | Needed to propagate positions to other epochs. |
| `phot_g_mean_mag`, `phot_bp_mean_mag`, `phot_rp_mean_mag` and each `_flux_over_error` | Gaia gives no magnitude errors: the random error is 1.0857 / flux_over_error. |
| `radial_velocity`, `radial_velocity_error`, `grvs_mag`, `grvs_mag_error` | |
| `ruwe`, `astrometric_params` | `astrometric_params` replaces DR3's `astrometric_params_solved`, with new codes (below). |
| `ref_epoch` | 2017.5 throughout. |
| `tentative_parallax_bias` | ESA's parallax zero-point, per source. |
| `astrometry_origin`, `g_photometry_origin`, `colour_origin`, `radial_velocity_origin` | Which module supplied the values. |
| `unreliable_astrometry`, `unreliable_g_photometry` | ESA's warnings. |
| `phot_variable_flag` | |
| `dr3_source_id` | The probable DR3 match from `dr3_neighbourhood`, or null when there is none. |
| `_healpix_29` | Sort index. |

- **Correct the parallax before computing a distance:** `parallax - tentative_parallax_bias`.
  The bias is about -0.055 mas, so a raw-parallax distance is about 5% too long at 1 kpc.
  Checked against GSP-Phot distances at 20 sigma or better: after the correction they agree
  with 1000 / parallax to 0.2-0.7% (median) in all three sample regions, and to 4-7% before.
  The sign is confirmed by that test.
- **`astrometric_params` codes in the samples:** 95 for about 90% of rows (five parameters
  and pseudocolour), 3 (position only), 31 (only from the crowded-field pipeline), and
  2015, 2079, 2463, 3999, 4127, 6175 for non-single-star solutions. Decode them from the data
  model; don't reuse DR3's meanings.
- **Consolidated astrometry:** 0.05% to 1.7% of rows took their astrometry from an orbital
  or acceleration solution, and 2% to 7% from the crowded-field pipeline (SEApipe).
  `unreliable_astrometry` is set on 11% of rows in sparse and medium fields and 41% in a
  dense one.

## Companion columns

56 columns, 81.6 bytes per source (fewer in dense fields, where fewer stars have parameters),
163 GB in build `v1`.

| Group | Columns | Uncertainty | Coverage in samples |
| --- | --- | --- | --- |
| Alignment | `source_id` | | every row |
| ESA's preferred values | `ap_origin`, `teff`, `logg`, `mh`, `extinction_origin`, `ag`, `ebpminrp` | **none** | 46-60% |
| Classification | `classprob_dsc_combmod_star`, `_quasar`, `_galaxy` | **none** (probabilities) | 55-94% |
| Candidate lists | `in_qso_candidates`, `in_galaxy_candidates`: membership of ESA's `qso_candidates` and `galaxy_candidates` tables, which is what `all_source_flags` records, read from 13 million ids rather than 2.8 billion rows | | every row |
| GSP-Phot | `teff_gspphot`, `logg_gspphot`, `mh_gspphot`, `distance_gspphot`, `ag_gspphot`, `ebpminrp_gspphot`, `radius_gspphot`, each with `_lower` and `_upper`; `libname_gspphot` | 16th and 84th percentiles | 46-60% |
| FLAME | `radius_flame`, `lum_flame`, `mass_flame`, `age_flame`, `evolstage_flame`, each with `_lower` and `_upper`; `flags_flame` | 16th and 84th percentiles | 17-40% |
| ESP-UCD | `teff_espucd`, `teff_espucd_uncertainty`, `flags_espucd` | one value | under 1% (ultracool dwarfs) |
| ESP-ELS | `spectraltype_espels`, `flags_espels_spectraltype` | **none** (a class tag) | 9-30% |

- **ESA's preferred values** equal GSP-Phot's wherever `ap_origin` is `ap_xp` (99.6% for
  `teff`, 100% for the others). They differ where ESA preferred another module: `ap_rvs`,
  `ap_hot` or `vari_rrlyrae`, about 0.5% of rows, mostly bright or hot stars. `ap_xp` names
  a table, not a module: for an ultracool dwarf such as Proxima Centauri, ESA's `teff` is
  ESP-UCD's and its `logg` and `mh` are empty. So the API compares values, not origins, to
  say which module's value is the preferred one.
- **Left out, with what each would add:** infrared extinctions and absolute magnitudes (127
  GB), FLAME model extras (45 GB), A0/A_BP/A_RP (39 GB), A_V and E(B-V) (26 GB), GSP-Phot mass
  and age (25 GB; FLAME's are preferred), fit diagnostics (19 GB), [Fe/H] (14 GB), GSP-Phot
  absolute G (13 GB, the likeliest to add for the H-R diagram). All of `ap_xp` would be
  about 481 GB.
- **`ap_xp` rows for sources outside `gaia_source`** (0.4-0.5%) aren't kept.

## How the build works

`pnpm ingest gaia-dr4-tiles` builds both, core and companion, in one run
([gaia_dr4.py](ingest/src/arcosmos_ingest/gaia_dr4.py)). `ingest/README.md` has the commands.

1. **List** the files of the four tables with their sizes and ETags, and group them by
   region. Every region must have its `GaiaSource` files; the others may have none.
2. **Convert each region** (pass 1):
   - read only the needed column chunks of each file, with ranged reads pinned to the ETag;
   - join `dr3_neighbourhood`'s probable matches, `ap_xp` and `all_source_flags` by
     `source_id`;
   - split the rows into those that stay and the strays;
   - write the core and companion tiles to a local stage, and the strays beside them.
3. **Place the strays** (pass 2): add each tile's incoming strays, sort, check, upload both
   tiles, delete them from the stage.
4. **Publish:** each build's `partition_info.csv`, then `metadata.json`, the core first.
   Neither is published unless the core holds 2,000,033,276 sources (except a test build of
   chosen regions, published as partial).

**Checks:**
- the rows read equal the rows the source footers declare;
- one row per `source_id`;
- every row lies in its tile;
- a source has at most one probable DR3 match;
- the companion's ids equal the core's, row for row;
- each written tile reads back identical.

**Resuming:** rerun the same command. A staged region is reused when its sources' ETags and
the layout match; an uploaded tile is skipped when its R2 metadata matches.

**What it moves:** the test build read 1.35 GB and wrote 1.39 GB for 6.04 million sources, so
a full build reads about 450 GB and writes about 460 GB to R2, with as much staged locally:
stage on G:, not C:. At the test's rates (about 460 Mbps down, 570 Mbps up with 6 workers)
that is about four hours.

**Reading tiles back from R2 to the desktop:** one stream per object crawls and stalls here.
Use concurrent ranged reads with retries, as the build's own reads of ESA do.

## Identity

- **DR4 is its own catalog**, `gaia-dr4`, beside `gaia-dr3`. Measurements from the two are
  listed apart, each with its release, never blended.
- **`Gaia DR4 <id>` resolves** through the core tile: its row, then `dr3_source_id` (or
  the same number, confirmed by position: below), then the existing resolution of
  `Gaia DR3 <id>`, so a star SIMBAD knows reaches its stored object.
- **DR4 is the default for Gaia-only stars.** A DR4 source with no stored object gets a
  computed id with its own release marker. A DR3 computed id resolves to the DR4 object when
  `dr3_neighbourhood` calls the pair a probable match, as a merged object's id does, so ids
  already handed out keep working. Without a probable match, each stays its own object.
- **From DR3 to DR4:** a DR3 id finds its DR4 row under the same number, confirmed by that
  row's `dr3_source_id`. That covers 1,734,668,258 of the 1,789,352,961 probable matches
  (96.9%).
  - **The renumbered rest** are in the links build `catalogs/gaia/dr4-links/v1` (`pnpm ingest
    gaia-dr4-links`, 558 MB, 3.6 minutes): 54,649,882 DR3 ids, each with its DR4 id.
  - **Layout:** partitioned by the pixel the DR3 id encodes, on the DR4 tiles, and sorted by
    DR3 id in 10,000-row groups, so a lookup reads one small row group.
  - **Left out:** 17,389 DR3 sources whose probable matches are two or more renumbered DR4
    sources. They stay DR3 objects.
  - **A stored object** gets its DR4 counterpart the same way, through its `gaia_dr3`
    identifier.
- **A shared number confirmed by position** (built 2026-12-13, on the user's request):
  `dr3_neighbourhood` gives many sources with a non-single-star solution no DR3 match. Such
  a DR4 source is taken for the DR3 source of its own number when all of these hold:
  - DR4's row has no `dr3_source_id`;
  - DR3 has a source of that number, and the links build gives it to no renumbered DR4
    source;
  - that source, moved from J2016.0 to J2017.5 by its proper motion and parallax
    (`moveStar`), lies within 1" of DR4's position;
  - their G magnitudes, where both have one, are within 1.

  Resolutions and identifiers name it `same_source_id_and_position`
  (`sameSourceByPosition` in `api/src/v1/gaia-objects.ts`), beside `dr3_neighbourhood`. It
  works both ways: `Gaia DR4 <id>` reaches the DR3 source's stored object, and a DR3 id or a
  stored object finds the DR4 source.
  - **Measured on the exoplanet candidates' hosts** (2026-12-13), with DR3's position moved:
    - ESA links 8,805 hosts to the DR3 source of their own number. 99.9% of them lie within
      13 mas, all within 0.56", and their G magnitudes are within 0.14.
    - Of the 643 hosts ESA links to none, 629 share their number with a DR3 source. Every one
      lies within 20 mas, and their G magnitudes are within 0.12.

    Another source in the same order-12 pixel is arcseconds away, so 1" leaves room both ways.
  - **What it costs:** only a DR4 source with no `dr3_source_id` is checked. The check reads
    the DR3 source's ids and position (about 0.3 MB) and the links, in parallel, and DR4's
    position unless its row was read already.
    - Resolving the source's designation checks it only once a stored object answers to the
      DR3 designation.
    - Loading it as an object of its own checks it always, for its DR3 identifier and its row
      in the nearby-stars table.
  - It doesn't break the rule against joining on a bare number: the number only says which
    DR3 source to compare.
- **In a sample region:** 94.5% of DR4 sources had exactly one probable DR3 match and none
  had two; 7 DR3 sources split into two DR4 sources.

## How the API and apps use it

- **Gaia-only objects** (lookup) show DR4's measurements, and from the companion a
  temperature, gravity, metallicity, distance, radius, luminosity, mass and age where ESA
  gives them, each labelled as a model estimate.
- **Their type comes from Gaia's classification** (decided 2026-12-04): `star` when
  DSC-Combmod's star probability is above 0.5, as DR3's `classlabel_dsc` took a class;
  `galaxy` when the quasar or galaxy probability is above 0.5 and ESA's candidate table for
  that class lists it too; else untyped. A typed star gets the lookup's portrait, colored by
  its model temperature when nothing else gives one, and the size comparison draws it at
  its model radius.
- **Radius, best evidence first** (`starRadius` in `frontend/src/components/apps/sizes/radius.ts`):
  1. derived from a measured angular diameter;
  2. a radius a catalog publishes (the NASA Exoplanet Archive's);
  3. derived from JSDC's estimated diameter;
  4. the literature compilation's, from a luminosity and a temperature, since a person
     chose it;
  5. Gaia's model radius: FLAME's, else GSP-Phot's.

  A Gaia model radius is its own kind of evidence ("model"), not a published radius, so it
  never outranks an estimate.
- **The Milky Way map** places a star by its corrected parallax where that is good to 5 sigma,
  else by its GSP-Phot distance:

  | Sample region | Parallax ≥ 5σ | With GSP-Phot distances |
  | --- | --- | --- |
  | sparse | 42% | 63% |
  | medium | 16% | 55% |
  | dense | 4.5% | 47% |

  The stars GSP-Phot adds lie at a median 2.9 to 4.3 kpc, out to about 9 kpc, with a median
  half-width of 8-10%.

  As built (`gaia_slice.py`, `gaia_octree.py`; 2026-12-04):
  - **A parallax ESA flags as unreliable** (`unreliable_astrometry`) places nothing, and
    GSP-Phot's distance may place the star instead. In a crowded tile these were 12% of the
    stars a parallax placed. Within 100 pc they were nearly all of them: in four test tiles
    the rule cut such stars from 5,432 to 608, about what that volume should hold.
  - **GSP-Phot fits every source as a star,** so a source DSC-Combmod classes as a quasar or
    a galaxy (probability above 0.5) isn't placed by it.
  - **The octree stops at 20 kpc.** GSP-Phot places 2-3% of its stars beyond 20 kpc, out to
    its 100 kpc limit, with intervals as tight as nearer stars' and 97% of them classed as
    stars. At G ≈ 19 that makes them giants at 30-60 kpc, far more than the halo holds. No
    parallax places a star beyond about 19 kpc. The slice keeps them, so the limit can move
    without a new download (`gaia-octree --max-distance`).
  - **GSP-Phot misplaces the Magellanic Clouds.** Of the stars it places within 9° of the
    LMC's center, 8.5 million land between 1 and 20 kpc (3.7 million at 2-5 kpc, where
    parallax places 186,000) and 2.3 million beyond, only about 0.8 million near its true
    50 kpc. Within 4° of the SMC, 1.4 million land within 20 kpc. In the octree they are two
    dense spikes below the disk, at b ≈ −33° and −44°, the densest patches of sky among the
    stars over 1 kpc below the plane (measured 2026-12-04). Not yet left out; of the 29.7
    million placed beyond 20 kpc, 2.8 million are in the Clouds' directions.
  - **Each record's flags** say how it was placed: by a model distance; a distance uncertain
    by over 10% (a parallax under 10σ, or GSP-Phot's percentiles over 10% either side); RUWE
    over 1.4; ESA's unreliable astrometry or G photometry. The app's card turns each into a
    warning.
  - **Absolute G** is G + 5 − 5 log₁₀(d), with no extinction correction. The slice keeps
    GSP-Phot's `ag_gspphot` and `ebpminrp_gspphot` for a later correction.
- **The H-R diagram** can correct for dust with `ag` and `ebpminrp`, and use corrected
  parallaxes.

## Warnings the API and apps must carry

1. ESA's preferred values, the class probabilities and the ESP-ELS spectral type have no
   uncertainty.
2. The bounds are the 16th and 84th percentiles: two sides that can differ, not ±1σ.
3. GSP-Phot and FLAME values are model estimates from stellar models and priors. Never mix
   them with measurements.
4. A DR4 parallax needs the zero-point correction before it gives a distance.
5. Coverage is partial: about half the sources have GSP-Phot values, fewer have FLAME's.
6. `unreliable_astrometry` and `unreliable_g_photometry` are ESA's own warnings; show them.

## Exoplanet candidates

Built 2026-12-13: `pnpm ingest gaia-dr4-candidates`
([gaia_dr4_candidates.py](ingest/src/arcosmos_ingest/sources/gaia_dr4_candidates.py), with
tests) and the API's `candidates.ts`.

- **`gaia_exoplanet_candidates`** is 9,595 rows on 9,581 sources:
  - Gaia-ASOI, astrometric, 8,225;
  - Gaia-TROI, transit, 1,309;
  - Gaia-RVOI, radial velocity, 61.

  It holds ids, not parameters. 914 name a known system, and some have since been
  confirmed (`gaia_confirmed_id`: Gaia-ASOI-00047 is Gaia-4).
- **What's loaded** goes into the schema `gaia_dr4_candidates`, one release per load, as the
  catalog `gaia-dr4-exoplanet-candidates`:
  - the list, as published;
  - the rows about the candidates' sources from the tables behind them:
    - orbits: `nss_two_body_orbit` (9,369) and its supplement (802);
    - acceleration, jerk and two-companion solutions: `nss_multiple_orbits` (405) and its
      supplement (44);
    - masses with bounds: `nss_masses` (7,610) and its supplement (801);
    - transits: `vari_planetary_transit` (1,007);
    - ESA's checks: the three `nss_orbital_alternative_validation_criteria_*` tables (2,835,
      413 and 22);
  - `hosts`: each candidate's source as our DR4 build `v1` has it (15 core columns and the
    class probabilities), not ESA's copy.

  Each ESA table is read whole and filtered (about 3.1 GB, mostly `nss_two_body_orbit`).
  Columns keep ESA's names, types and documentation, and an empty string loads as null.
- **9 candidates give a DR3 id.** ESA documents the list's `source_id` as a DR4 id, but 9
  carried over from DR3 give DR3's, which DR4 renumbered:
  - the candidates are Gaia-RVOI-00002, -00004 and -00007, Gaia-TROI-00014 and -00035, and
    WASP-11, WASP-26, WASP-66 and WASP-103;
  - the hosts pass looks each source up under its number, then as a DR3 id in the links
    build, and each of the 9 has one probable DR4 match;
  - `hosts.candidate_source_id` is the number the list gives, and `found_by` says which way
    the source was found (`source_id` 9,572, `dr3_neighbourhood` 9);
  - the solution tables are filtered by both numbers.
- **Quirks:** `origin` and `solution_type` are lists separated by `;`. `comments` holds ESA's
  flags and other candidates' ids. The flags are REJECTED 87, SB2 26, REVIEW 12, SPURIOUS 3,
  SB1, SIB and DIB. The API splits them into `flags` and `related_candidates`, and shows them,
  never drops them.
- **18% of hosts have no parallax in `gaia_source`** (1,771 of 9,581): ESA leaves it empty
  for many sources with an orbital solution, which carries a parallax of its own. So a host's
  distance comes from `gaia_source`'s parallax, else from the first solution its
  `solution_type` names that has one (a main table before its supplement), with no zero-point
  correction.
- **Hosts are what `GET /objects/{identifier}` gives for the DR4 designation:** the stored
  object their DR3 counterpart leads to, else the DR4 source as an object of its own, with a
  computed id. Locally, 5,386 hosts reach a stored object through ESA's `dr3_source_id`, and
  435 more through the same number confirmed by position (Identity, above).
- **643 hosts have no DR3 counterpart from ESA,** and none of them has a `gaia_source`
  parallax.
  - 629 share their number with a DR3 source, which lies on them once moved, so the rule
    links them. `hosts` carries that DR3 source's values (`same_number_dr3_*`), and the
    candidate routes apply the rule to them as `GET /objects` applies it to the tiles.
    `gaia_source.dr3_matched_by` says which way a host was linked.
  - 435 of the 629 are stored objects. Gaia-ASOI-01310's host, DR4 470826482637310848, is
    Stein 2051 B: a white dwarf at 5.5 pc, while its solution's parallax is 181 mas.
  - The other 14 have no DR3 source of their number, and stay DR4 objects of their own.
- **In the API** (additions under v1):
  - `GET /exoplanets/candidates`: filtered by method, flags, confirmation and host distance,
    sorted by id or distance, with cursors;
  - `GET /exoplanets/candidates/{id}`: one candidate, by its id as ESA writes it or loosely
    (`gaia-asoi-12`);
  - `GET /objects/{identifier}/exoplanet-candidates`: the candidates whose host is the
    object;
  - `GET /catalogs/gaia-dr4-exoplanet-candidates/records/{key}`: a candidate by its id, or a
    table's rows for a source as `<table>:<source_id>`.

  Each candidate carries its host, its DR4 source's position and measurements, the parallax
  used, and every solution, mass and validation row, each one's values as measurements with
  their record. Candidates are never objects, and never join `/planets` or `/exoplanets`,
  whose meaning v1 fixes.
- **Confirmed planets** (Gaia-4 b) reach us through the NASA Exoplanet Archive's monthly
  refresh.
- **Measured locally:** one candidate 116 ms, a page of 200 by distance 200 ms, an object's
  candidates 93 ms.
- **Not built yet:**
  - transit depth as a measurement: it is in mmag, which `@arcosmos/astronomy` lacks, so
    only the record has it;
  - `rv_combined_orbital_solutions`;
  - an MCP tool;
  - the apps.

## Measurements behind this

Three regions of different density, 2026-12-02: 233 (order 2, sparse), 03210 (order 4) and
7000120 (order 6, dense), 3.15 million sources.

- **Core:** DR3's 33 columns took 118-127 bytes per source, the 44 above 126-136 plus 4.8 for
  `dr3_source_id`.
- **Companion:** 82.5 bytes per source for its 55 data columns (about 165 GB), row groups
  about 2 MB. The 16th and 84th percentile bounds are two thirds of it.
- **Duplicates:** none in the samples.

The test build `test-1` (2026-12-02): six regions (230 to 233, 03210, 7000120), 6,036,968
sources, under `catalogs/gaia/dr4/test-1` and `catalogs/gaia/dr4-ap/test-1`.

- **Sizes:** core 129.5-140.2 bytes per source, companion (with `source_id`) 70.6-100.6, the
  dense region the smallest. Spread over 2.0 billion sources, about 275 GB and 185 GB.
- **Read back from R2 and checked:**
  - every tile's core and companion aligned, with the same row groups;
  - every row in its tile, sorted, and each source in one tile;
  - 85-95% of sources linked to DR3.
- **Compared with ESA's own files:** 2,129,254 sources in regions 03210 and 233, on all 99
  source columns, nulls included: no difference. The 16 sources missing were strays whose
  tiles the test didn't build.
- **Strays:** 107 left their regions; the 16 bound for built tiles were placed.
- **Decoded with the API's hyparquet** (text dictionaries, booleans, 64-bit ids, nulls).

## Status

- **2026-12-02:** researched, measured, decided.
  - The builder ([gaia_dr4.py](ingest/src/arcosmos_ingest/gaia_dr4.py), with tests) was
    written and test-built (`test-1`, above).
  - The full build `v1` was published the same day (below).
  - The links build `v1` was published, and `gaia-dr4` registered locally with
    `pnpm ingest gaia-release --release dr4 --build v1 --links v1`.
  - **The API reads DR4** (AGENTS.md, Gaia DR4 under Objects):
    - `Gaia DR4 <id>` designations and ids;
    - DR3 ids of Gaia-only stars resolving to DR4;
    - stored objects listing DR4's values;
    - DR4 measurements with the warnings above;
    - the record route.

    Tested on a fixture of real rows, and run against the real bucket through `wrangler dev`.
- **Production needs:** `pnpm ingest:prod gaia-release --release dr4 --build v1 --links v1`,
  then an API deploy. Both wait for the user.
- **2026-12-04: the apps.** The lookup, the size comparison and the constellations' star
  card fall back on Gaia's model radius last. The lookup's key facts take DR4's model
  temperature, radius and mass last, labelled "(model)". The Measurements tab lists the
  model estimates in a group of their own under the warnings above, each with its pipeline
  and note. Checked on GJ 1245 A (G 208-44), whose only radius is FLAME's (0.153 R☉).
  Gaia-only objects are typed from DR4's classification (above): Gaia DR4
  5255978086921291648 is a star, drawn at 3333 K. The API now marks as ESA's preferred value
  the module's value that equals it, not GSP-Phot's whenever `ap_origin` is `ap_xp`.
- **2026-12-04: the viewer's octree.** `pnpm ingest gaia-slice --release dr4` read the core
  and companion builds in 62 minutes, at about 800 Mbps, into `G:/arcosmos-gaia/dr4-slice`
  (113 GB). It placed 998,366,246 of DR4's 2,000,033,276 sources:

  | Placed by | Stars | Within 100 pc | 1-5 kpc | Beyond 20 kpc |
  | --- | --- | --- | --- | --- |
  | Corrected parallax ≥ 5σ | 260,696,010 | 303,953 | 182,033,298 | 1,086 |
  | GSP-Phot's model distance | 737,670,236 | 31,143 | 493,954,721 | 29,727,668 |

  - 147,284,662 sources have no parallax, and 89,996,109 more have no zero-point.
  - 25,459,710 placed stars carry ESA's unreliable-astrometry flag (all of them placed by
    GSP-Phot, by the rule above); 22,555,065 have RUWE over 1.4.
  - 1,234,813 model distances belong to sources DSC-Combmod classes as a quasar or a galaxy,
    and place nothing.

  `gaia-octree --max-distance 20000` built the app's octree from it in 62 minutes on an NVMe
  SSD, into `D:/arcosmos-gaia/octree-dr4-20kpc`: 968,637,492 stars (29,728,754 placed
  beyond 20 kpc left out) in 100,331 nodes over 12 levels, 34.9 GB with both ids' files,
  and a 7.3 MB index. Production serves it from the public R2 bucket `arcosmos-octree`, at
  `https://octree.arcosmos.space/gaia/dr4/v1` (uploaded 2026-12-06; AGENTS.md, Cost
  guardrails).
  - **The root cube has the Sun a third of the way across.** The first build centered it,
    so the Sun was a corner of eight nodes at every level. Each large node around the
    starting camera then held a few stars beside it, the app takes a node whole by its
    brightest star, and from there the field could draw only stars brighter than about
    G = 3.3: a black view. Built off center, the starting view's 2 million stars reach
    G = 8.7 (600,000 on a touch screen reach 7.1), against 9.7 for the 1 kpc DR3 octree.
    Choosing star by star, 2 million would reach 11.5.
  - **Its index is 7.3 MB** (478 KB for the 1 kpc DR3 octree), and the app reads all of
    it before drawing. To split before it's hosted.

  The Milky Way map (then called Gaia) reads DR4 octrees: it names picks `Gaia DR4 <id>`,
  hides its own stars by their DR3 counterparts, and warns of model distances and ESA's flags.
- **2026-12-13: the exoplanet candidates** (above), loaded locally with their solutions and
  served by the API and both SDKs. Production needs `pnpm ingest:prod gaia-dr4-candidates`,
  then an API deploy.

## The v1 build

Published 2026-12-02 at `catalogs/gaia/dr4/v1` (core) and `catalogs/gaia/dr4-ap/v1`
(companion), in the bucket `arcosmos-dev`, which production reads too.

| | |
| --- | --- |
| Sources | 2,000,033,276, ESA's count exactly |
| Tiles | 1,788 in each build |
| Core | 267.0 GB, 133.5 bytes per source |
| Companion | 163.2 GB, 81.6 bytes per source |
| Strays moved to the tile of their position | 65,888, all placed |
| Linked to a DR3 source (`dr3_source_id`) | 1,789,352,961 (89.5%); none with two probable matches |
| `ap_xp` rows kept | 993,081,529 of 999,939,280 (6,857,751 belong to sources outside `gaia_source`) |
| In the quasar / galaxy candidate tables | 4,997,731 / 7,783,238 |

**How it ran:** on the desktop, from about 12:45 to 17:10. Downloads ran at about 600 Mbps
and uploads at about 350 Mbps. Three runs were needed, each resuming the last:

1. A Windows scanner held a freshly written file and its rename failed. The rename now
   retries.
2. Committed memory neared the machine's limit, mostly from other programs, so the build
   was restarted with 3 workers instead of 6.
3. That restart stopped four tiles between rewriting their staged core and companion, so
   the two no longer matched. The checks refused those tiles, and nothing wrong was
   uploaded. Pass 2 now writes merged tiles to `out/` and never changes the stage. A stage
   that fails the checks is staged afresh, which a test covers.

The logs are `G:/arcosmos-gaia/dr4-v1-build*.log`.
- **Built on it since** (Status, above): the API, DR3-to-DR4 resolution, the model-radius
  evidence, the viewer's octree and the exoplanet candidates' hosts.
