// Generated from packages/sdk/openapi.json by scripts/generate.ts: `pnpm --filter @arcosmos/sdk generate`.
// Arcosmos API v1, OpenAPI 3.1.0. Don't edit by hand.
import type { Quantity } from '@arcosmos/astronomy'

/** Every schema the API's responses and request bodies are made of, by its name in the document. */
export interface Schemas {
  ObjectResponse: {
    data: Schemas['Object']
    metadata: Schemas['ObjectMetadata']
  }
  Object: {
    /** Arcosmos's stable id for the object. */
    id: string
    canonical_name: string
    object_type: string | null
    object_type_source: Schemas['Source'] | null
    position: Schemas['Position'] | null
    identifiers: Schemas['Identifier'][]
    relations: Schemas['Relation'][]
    measurements: Schemas['Measurement'][]
    /**
     * Values the API computes from `measurements`, each with its method and inputs. Empty when the inputs a method needs are missing.
     *
     * - `radius` by `angular_diameter_and_parallax`: a star's radius from its measured angular diameter and its parallax, `R = (theta / 2) * (1 / parallax)`. In solar radii that is `theta / parallax * au / (2 R_sun)`, about `107.516 * theta / parallax` for both in mas, with `au = 149,597,870.7 km` and the IAU nominal `R_sun = 695,700 km`. One sigma, to first order: `sigma_R / R = sqrt((sigma_theta / theta)^2 + (sigma_parallax / parallax)^2)`.
     *   - The diameter is the most precise limb-darkened diameter (smallest relative error) among those that have a published error and lie between 1 and 1.2 times the uniform-disk diameter of the same measurement, when it gives one. A limb-darkening correction is never below 1 and stays under about 1.12 even for a fully darkened disk, so a value outside that range is not a diameter: JMDC has rows whose limb-darkened column holds the ratio of the two. A value whose note says its authors revised it in a later publication (`See values Updated in ...`, `... with markedly different values`) is skipped too, as are diameters a paper adopted rather than measured (2014ApJ...797..119M), three JMDC lists under the wrong star, two their own paper gives grounds to doubt (those of beta Sagittae and lambda Herculis, 1989ApJ...340.1103H), and those of a paper whose errors JMDC copied 10 to 100 times too small (2013MNRAS.434..437C).
     *   - A diameter from the literature compilation (`literature`, values copied by hand from papers) comes before any other: its values were chosen for the purpose, such as a red supergiant's near-infrared continuum diameter over a broad-band one, which measures the molecular layers around the star.
     *   - The parallax is SIMBAD's, the one it adopts for the star, else the most precise other one. It must be positive and at least 5 times its error, beyond which `1 / parallax` is a poor distance. When the literature compilation gives a usable parallax or a distance (below), its first usable one is used instead.
     *   - A star whose surface is extended or pulsates (Mira variables, Cepheids, red supergiants) has no single size: its diameter depends on the wavelength and the date. The diameter's `basis` gives the band and its `note` the catalog's caveats.
     * - `radius` by `estimated_angular_diameter_and_parallax`: the same formula and parallax, from an angular diameter estimated rather than measured (`angular_diameter_limb_darkened_estimated`, from JSDC). It is given only when no measured diameter qualifies, however precise the estimate: an estimate rests on relations calibrated on measured diameters. Nor is it given for a star with a published radius (a `radius` among its `measurements`, in solar radii and not a limit), which comes before it. An estimate whose `angular_diameter_estimate_chi2` is above 5 is skipped, as JSDC itself flags those. Its error includes 2% for the method's biases. It is least reliable for stars unlike those the relations were calibrated on: supergiants, peculiar stars and unresolved binaries.
     * - `radius` by `angular_diameter_and_distance` or `estimated_angular_diameter_and_distance`: as the two above, at a `distance` the literature compilation gives (from a cluster or association the star belongs to, or parallaxes averaged): `R = theta * d * au / (2 R_sun)`, about `107.516 * theta * d` for theta in mas and d in kpc. The compilation lists a distance only where a star's radius should be computed at it, so its parallaxes (masers, say) and distances with an error come before the catalogs' parallaxes, the first usable one it lists first; an asymmetric error counts as its larger side.
     * - `radius` by `luminosity_and_temperature`: by the Stefan-Boltzmann law, `R / R_sun = sqrt(L / L_sun) * (5772 K / T)^2`, with the IAU nominal solar temperature, from a luminosity (or `log_luminosity`) and an effective temperature that one publication in the literature compilation gives together. One sigma: `sigma_R / R = sqrt((sigma_L / 2L)^2 + (2 sigma_T / T)^2)`, or null when either has no error. A `log_luminosity` converts to `L` with each end of its error, `10^(log L + sigma)` and `10^(log L - sigma)`, and the larger side is `sigma_L`. Among several publications, the first luminosity the compilation lists whose publication also gives a temperature. It is given only when no angular diameter can be placed: the luminosity rests on the distance and extinction its paper assumed, and the temperature on a model, so it is the least direct.
     * - `distance`, the object's distance from the Sun in parsecs, from one measurement:
     *   - by `parallax`: `1000 / parallax` for the parallax in mas, with one sigma `d * sigma_parallax / parallax`. No zero-point correction is applied, Gaia DR4's included.
     *   - by `published_distance`: a published `distance` in pc, kpc or ly, converted to parsecs.
     *   - The measurement is the one the `radius` was computed at, when it was computed from an angular diameter, so the two agree. Else the one a radius would be computed at: the literature compilation's first usable parallax or distance, else SIMBAD's parallax, else the most precise other parallax, Gaia DR4's included, each at least 5 times its error. Else the first `distance` published, with or without an error. None is given when none of those is known: a parallax under 5 sigma gives no distance.
     *
     * The error of an input is its symmetric error, or the larger side of an asymmetric one; an error of zero counts as none. At most one `radius` is given, by the first method above that has its inputs, and at most one `distance`.
     *
     * Where the literature compilation gives several values of an input, its curators decide which is used by the order they list them in, not by their precision: a value superseded by a better measurement never leads, a more direct method comes first (a parallax before a kinematic distance, a temperature fitted to a spectrum before one adopted), published values come before preprints, and then the more precise and the newer. The values passed over are still listed in `measurements`.
     */
    derived: Schemas['DerivedValue'][]
    sources: Schemas['CatalogRecord'][]
  }
  /** Where a value comes from. */
  Source: {
    /** The catalog the value comes from. `metadata.catalogs` describes it. */
    catalog: string
    /** The catalog release the value was read from. */
    release: string | null
    /** The record's key in the catalog: a SIMBAD oid, a planet or host name, a source id, a JMDC star name, a HIP number. */
    record?: string
  }
  Position: {
    ra: number
    dec: number
    unit: 'deg'
    frame: string | null
    /** A Julian year; null when the source does not state it. */
    epoch: number | null
    uncertainty: Schemas['ErrorEllipse'] | null
    quality?: string
    reference?: Schemas['Reference']
    source: Schemas['Source'] | null
  }
  /** An error ellipse. */
  ErrorEllipse: {
    kind: 'error_ellipse'
    major: number | null
    minor: number | null
    /** Position angle of the major axis, east of north. */
    angle_deg: number | null
    unit: string
  }
  /** The publication a value comes from: an ADS bibcode, or a citation with a link. */
  Reference: {
    bibcode?: string
    label?: string
    url?: string
  }
  /** One identifier as written, with every source that lists it. */
  Identifier: {
    identifier: string
    /** The catalog or scheme the identifier belongs to. */
    namespace: string
    sources: (Schemas['Source'] & {
      confidence: number
      method: string
    })[]
  }
  Relation: {
    relation: ('orbits' | 'orbited_by') | (string & {})
    object: Schemas['ObjectSummary']
    confidence: number
    method: string
    source: Schemas['Source']
  }
  ObjectSummary: {
    id: string
    canonical_name: string
    object_type: string | null
  }
  /** One value from one catalog record, exactly as published. Values are never converted, averaged or combined: a SIMBAD parallax and a CNS5 parallax are two measurements. A value the catalog leaves empty is omitted, never zeroed. */
  Measurement: {
    /** What was measured: parallax, proper_motion_ra, proper_motion_dec, radial_velocity, redshift, distance, effective_temperature, radius, mass, minimum_mass, metallicity, luminosity, log_luminosity, log_surface_gravity, age, orbital_period, semi_major_axis, eccentricity, inclination, equilibrium_temperature, insolation_flux, spectral_type, morphological_type, classification, angular_size_major_axis, angular_size_minor_axis, angular_size_position_angle, angular_diameter_limb_darkened, angular_diameter_uniform_disk, angular_diameter_limb_darkened_estimated, angular_diameter_estimate_chi2, magnitude_<system>_<band> (`magnitude_gaia_g`), magnitude_<band> (`magnitude_v`), color_<system>_<band>_<band> (`color_johnson_b_v`), and others. A magnitude named by its band alone (`magnitude_u`, `_b`, `_v`, `_r`, `_i`, `_j`, `_h`, `_k`) is one of SIMBAD's, compiled from the paper its reference names, so the band's exact system varies with the paper (R and I Johnson's or Cousins', J, H and K 2MASS's or another survey's). Its `basis`, where SIMBAD gives one, says whether it is a Vega or an AB magnitude. `classification` is the catalog's own code for the object's type (SIMBAD's main type, such as `LP?`), not the canonical type an object's `object_type` gives. `proper_motion_ra` is mu_alpha* = mu_alpha cos(dec). A star's angular diameter is limb-darkened when corrected for its darker edge, the diameter of the star itself; a uniform disk fitted to the data is a few percent smaller, depending on the wavelength. An `_estimated` diameter was not measured: JSDC computes it from the star's magnitudes and spectral type, through surface-brightness relations calibrated on measured diameters, and `angular_diameter_estimate_chi2` says how far its estimates from different pairs of magnitudes disagree. Gaia DR4's astrophysical parameters are model estimates too, so each quantity ends in `_estimated`: `effective_temperature_estimated`, `log_surface_gravity_estimated`, `metallicity_estimated`, `distance_estimated`, `extinction_gaia_g_estimated`, `reddening_gaia_bp_rp_estimated`, `radius_estimated`, `luminosity_estimated`, `mass_estimated`, `age_estimated`, `evolutionary_stage_estimated` and `spectral_type_estimated`. Their `basis` names the pipeline (GSP-Phot, FLAME, ESP-UCD, ESP-ELS), and their uncertainty is the 16th and 84th percentiles ESA publishes (`percentiles`), or none where ESA gives none. Gaia DR4 also gives `parallax_zero_point`, ESA's tentative zero-point for the source, to subtract from its parallax before computing a distance; `class_probability_star`, `_quasar` and `_galaxy` (probabilities, not classifications); and `photometric_variability`, its variability flag. Gaia DR4's exoplanet candidates (`GET /exoplanets/candidates`) add an orbit's elements as its solution publishes them: `argument_of_periastron`, `longitude_of_ascending_node`, `photocentre_semi_major_axis` (the orbit of the light's centre on the sky, an angle), `radial_velocity_semi_amplitude` (the primary's), and `transit_duration`; from nss_masses, the companion's `mass` and the primary's `host_mass`, and ESA's `exoplanet_candidate_probability` and `low_mass_companion_probability` (that the companion is below 20 and 80 Jupiter masses). */
    quantity: string
    /** The value as published. */
    value: number | string
    /** Written one way for every catalog: deg, arcmin, mas, mas/yr, km/s, km, pc, kpc, AU, d, Gyr, K, mag, dex, R_earth, M_earth, R_sun, M_sun, L_sun, S_earth (flux relative to Earth's), log10(L_sun), log10(cm/s^2), M_jup, yr, W. Null for a dimensionless value or a label. */
    unit: string | null
    uncertainty: Schemas['SymmetricUncertainty'] | Schemas['AsymmetricUncertainty'] | Schemas['ErrorEllipse'] | Schemas['PercentileUncertainty'] | null
    /** Set when the value is a limit rather than a measurement. */
    limit?: 'upper' | 'lower'
    /** What the value is of, or how it was obtained, in the catalog's words. */
    basis?: string
    /** The catalog's quality grade for the value (SIMBAD: A best to E worst). */
    quality?: string
    /** The catalog's note on the value or the object, as published. JMDC's say how a diameter was derived and flag doubtful values, pulsating stars and binaries. */
    note?: string
    reference?: Schemas['Reference']
    source: Schemas['Source']
  }
  /** A one-sigma error, in the value's unit. */
  SymmetricUncertainty: {
    kind: 'symmetric'
    value: number
  }
  /** Upper and lower errors, in the value's unit. */
  AsymmetricUncertainty: {
    kind: 'asymmetric'
    /** The upper error (>= 0), as published. */
    plus: number | null
    /** The lower error (<= 0), as published. */
    minus: number | null
  }
  /** 16th and 84th percentiles of a distribution whose median is the value. */
  PercentileUncertainty: {
    kind: 'percentiles'
    p16: number | null
    p84: number | null
  }
  /** A value the API computes from published measurements, not one a catalog publishes. It names its method and its inputs, so it can be checked and recomputed. */
  DerivedValue: {
    /** What the value is: so far `radius` or `distance`. */
    quantity: string
    /** The value as computed, in full. */
    value: number
    /** Written as for measurements. */
    unit: string
    /** One sigma, propagated to first order from the published errors of the inputs. Null when an input has no error. */
    uncertainty: Schemas['SymmetricUncertainty'] | null
    /** How the value was computed. The field that holds it describes each method. */
    method: ('angular_diameter_and_parallax' | 'angular_diameter_and_distance' | 'estimated_angular_diameter_and_parallax' | 'estimated_angular_diameter_and_distance' | 'luminosity_and_temperature' | 'parallax' | 'published_distance') | (string & {})
    /** The published measurements the value was computed from, exactly as `measurements` lists them, with their sources and references. */
    inputs: Schemas['Measurement'][]
  }
  /** A catalog record matched to the object. */
  CatalogRecord: {
    catalog: string
    release: string | null
    record: string
    match: {
      /** How the record was matched to the object. */
      method: string
      confidence: number
    }
  }
  ObjectMetadata: {
    api_version: 'v1'
    generated_at: string
    resolution: Schemas['Resolution']
    catalogs: Schemas['Catalog'][]
  }
  /** How the request was resolved to an object. */
  Resolution: Schemas['ResolutionById'] | Schemas['ResolutionByIdentifier']
  ResolutionById: {
    query: string
    method: 'object_id'
    /** Set when the requested id was merged into this object. */
    merged_from?: string
  }
  ResolutionByIdentifier: {
    query: string
    method: 'identifier'
    matched_identifier: string
    namespace: string
    /** How the query relates to the object's own names: `name` is one of them as written (ignoring case and spaces), `name_variant` another spelling of one, `alias` another of its identifiers. `loose` matched only with spaces and punctuation ignored (`Stephenson 218` for Stephenson 2-18), which is tried among names, not designations, and only when nothing matches otherwise. */
    match: ('alias' | 'name_variant' | 'name' | 'loose') | (string & {})
    confidence: number
    matched_by: string
    source_catalog: string
    /** Set when other objects match the query as well as this one, and it was chosen because SIMBAD lists at least 10 times as many publications for it as for the next ("M 87" is the galaxy). They are in `other_candidates`, with their `citations`. Without such a lead, the query is ambiguous. */
    chosen_by?: 'citations' | (string & {})
    other_candidates: Schemas['Candidate'][]
  }
  /** Another object the query could name. */
  Candidate: {
    id: string
    canonical_name: string
    object_type: string | null
    matched_identifier: string
    match: ('alias' | 'name_variant' | 'name' | 'loose') | (string & {})
    confidence: number
    /** How many publications SIMBAD lists for the object, a measure of how studied it is. Null for an object without a SIMBAD record. */
    citations: number | null
  }
  /** A catalog a response draws on, with the release read and what its license asks of you. SIMBAD's ODbL requires attribution. */
  Catalog: {
    id: string
    name: string
    provider: string
    /** The catalog's active release, the one read. */
    release: string | null
    license: string | null
    /** How the catalog asks to be cited. */
    citation: string | null
    homepage_url: string | null
  }
  AmbiguousIdentifierError: {
    error: {
      code: 'ambiguous_identifier'
      message: string
      details: {
        candidates: Schemas['Candidate'][]
      }
    }
  }
  /** The request failed validation. `details.issues` says what is wrong. */
  InvalidRequestError: {
    error: {
      code: 'invalid_request'
      message: string
      details: {
        /** The part of the request that failed: param, query, json or header. */
        target: string
        issues: {
          path: string
          message: string
        }[]
      }
    }
  }
  /** The request sent no API key. Every route needs one. */
  ApiKeyRequiredError: {
    error: {
      code: 'api_key_required'
      message: string
    }
  }
  /** The request sent an API key that is malformed, unknown or revoked. */
  InvalidApiKeyError: {
    error: {
      code: 'invalid_api_key'
      message: string
    }
  }
  /** No object is known by the identifier, even ignoring case, spacing and punctuation. `details.suggestions` offers names that look like it; none is taken for it. */
  UnknownIdentifierError: {
    error: {
      code: 'not_found'
      message: string
      /** Given for a name or designation; not for an object id. */
      details?: {
        /** Objects whose names look like the identifier ("Betelguese" suggests Betelgeuse), most alike first, up to 5. Only names are compared, not designations; empty when none is close. */
        suggestions: Schemas['Suggestion'][]
      }
    }
  }
  /** An object whose name looks like a query nothing matched. A suggestion, not a match: resolve it by its id. */
  Suggestion: {
    id: string
    canonical_name: string
    object_type: string | null
    /** The name of the object that looks like the query. */
    name: string
    /** How alike the name and the query are, from 0.3 to 1: the trigram similarity of the two with spaces and punctuation removed. */
    similarity: number
    /** How many publications SIMBAD lists for the object. Null without a SIMBAD record. */
    citations: number | null
  }
  /** The key made too many requests in a short time, or the address sent too many keys that don't work. Retry after the seconds `Retry-After` gives. */
  RateLimitedError: {
    error: {
      code: 'rate_limited'
      message: string
    }
  }
  /** The account has used the requests its plan allows this month. `Retry-After` gives the seconds until the next month starts. */
  QuotaExceededError: {
    error: {
      code: 'quota_exceeded'
      message: string
      details: {
        /** The account's plan. */
        plan: string
        /** Requests the plan allows a month. */
        limit: number
        /** Requests counted this month. */
        used: number
        /** When the next month starts, in UTC. */
        resets_at: string
      }
    }
  }
  InternalError: {
    error: {
      code: 'internal_error'
      message: string
    }
  }
  UnavailableError: {
    error: {
      code: 'unavailable'
      message: string
    }
  }
  PlanetsResponse: {
    data: Schemas['Planet'][]
    metadata: Schemas['PlanetsMetadata']
  }
  Planet: {
    id: string
    canonical_name: string
    object_type: string | null
    /** How the planet is known to orbit the target: the catalog that says so, and how it was linked. */
    relation: {
      confidence: number
      method: string
      source: Schemas['Source']
    }
    measurements: Schemas['Measurement'][]
  }
  PlanetsMetadata: {
    api_version: 'v1'
    generated_at: string
    resolution: Schemas['Resolution']
    target: Schemas['ObjectSummary']
    catalogs: Schemas['Catalog'][]
  }
  NearbyResponse: {
    data: Schemas['NearbyStar'][]
    metadata: Schemas['NearbyMetadata']
  }
  /** A star found by a 3D search. `distance` is from the search center and `distance_from_sun` from the Sun; both are derived from parallaxes (see Distance), not published. `photometry` is as `GET /stars` gives it. */
  NearbyStar: {
    object: (Schemas['ObjectSummary'] & {
      /** `catalog_record`: identity sync linked this catalog record to the object. `shared_gaia_dr3`: SIMBAD lists the star's Gaia DR3 source for the object. */
      matched_by: ('catalog_record' | 'shared_gaia_dr3') | (string & {})
    }) | null
    designations: {
      cns5: number | null
      /** Gliese-Jahreiss number, from CNS5. */
      gj: string | null
      /** Component of a multiple system, from CNS5. */
      component: string | null
      hip: number | null
      /** Gaia DR3 source_id, as a string (it exceeds 2^53). */
      gaia_dr3: string | null
    }
    /** As published. Null for the Sun. */
    position: Schemas['StarPosition'] | null
    /** As published. Null for the Sun. */
    parallax: Schemas['Parallax'] | null
    distance: Schemas['Distance']
    distance_from_sun: Schemas['Distance']
    /** How many planets the NASA Exoplanet Archive lists for the star (so 0 for the Sun, whose planets come from the Solar System compilation). `/objects/{id}/planets` lists them, the Sun's too. */
    planet_count: number
    photometry: Schemas['StarPhotometry']
    source: Schemas['Source']
  }
  StarPosition: {
    ra: number
    dec: number
    unit: 'deg'
    frame: 'ICRS'
    /** The epoch of the published position, as a Julian year. */
    epoch: number | null
  }
  Parallax: {
    value: number
    unit: 'mas'
    uncertainty: Schemas['SymmetricUncertainty'] | null
  }
  /** A distance derived from parallax (1000 / parallax in mas), not published by a catalog. Its uncertainty is propagated to first order from the parallax errors; null when an error is missing. */
  Distance: {
    value: number
    unit: 'pc'
    uncertainty: Schemas['SymmetricUncertainty'] | null
  }
  /** Gaia G, BP and RP as published, CNS5's G and G - RP from Hipparcos for the stars Gaia has no G for, and the color and absolute magnitudes derived from them. */
  StarPhotometry: {
    /** Gaia G, as the row's catalog publishes it. CNS5 rows: CNS5's `Gmag`, Gaia EDR3 G as corrected by CNS5 (for a source in both catalogs it differs from GCNS's by up to about 0.03 mag, at G near 20), with CNS5's error. GCNS rows: Gaia EDR3 `phot_g_mean_mag`, whose error GCNS gives only as a flux over error ratio, which this table does not carry, so `uncertainty` is null. Null when there is no Gaia G: stars too bright for Gaia (Sirius A, Vega, Altair), most of which have `g_mag_from_hip` instead, and others Gaia did not measure. */
    g_mag: Schemas['Magnitude'] | null
    /** Gaia EDR3 BP, as the row's catalog publishes it. The nearby-stars table does not carry its error, so `uncertainty` is null; `GET /objects/{identifier}` lists CNS5's BP with its error. */
    bp_mag: Schemas['Magnitude'] | null
    /** Gaia EDR3 RP, as the row's catalog publishes it. Its error is not carried either. */
    rp_mag: Schemas['Magnitude'] | null
    /** Derived: the color `BP - RP`, `bp_mag` minus `rp_mag`, to 1e-9 mag (the magnitudes have at most 7 decimals, so this is their exact decimal difference: 4.7995 - 3.3206 is 1.4789). `uncertainty` is null because BP's and RP's errors are not carried. No reddening correction is applied. Null when either magnitude is missing. */
    bp_rp: Schemas['DerivedMagnitude'] | null
    /** Derived: the absolute G magnitude `M_G = G + 5 log10(parallax / mas) - 10`, which is `G - 5 log10(d / 10 pc)` at `d = 1000 / parallax`. Its one sigma, to first order, is `sqrt(sigma_G^2 + (5 / ln(10) * sigma_parallax / parallax)^2)`. `uncertainty` is null when G's error is not available (every GCNS row); `parallax_uncertainty` still gives the parallax term. The parallax may come from another source than G: CNS5 adopts one parallax per star (Gaia, Hipparcos or ground-based). No extinction correction (see `GET /stars`). Null unless the star has both G and a parallax. */
    absolute_g_mag: Schemas['AbsoluteMagnitude'] | null
    /** G estimated from Hipparcos photometry, as CNS5 publishes it (`GHIPmag`: the Hipparcos Hp magnitude converted to the G band), with CNS5's error. Not a Gaia measurement, and not interchangeable with `g_mag`: CNS5 gives it only for the Hipparcos stars it has no Gaia G for, such as Sirius A, Vega and Altair, about 140 rows, so a star has one or the other. Null on every other row, GCNS's included. */
    g_mag_from_hip: Schemas['Magnitude'] | null
    /** The color G - RP computed from Hipparcos V and I, as CNS5 publishes it (`G-RPHIP`), with CNS5's error. Given for the same stars as `g_mag_from_hip`, which have no Gaia BP or RP, so no `bp_rp`. Not the same color as `bp_rp`: G - RP spans about a third of BP - RP's range for the same stars. */
    g_rp_from_hip: Schemas['Magnitude'] | null
    /** Derived: the absolute G magnitude as `absolute_g_mag` gives it, from `g_mag_from_hip` instead of Gaia G, `g_mag_from_hip + 5 log10(parallax / mas) - 10`, with the same first-order uncertainty from CNS5's error for `g_mag_from_hip`. `GET /stars` bounds and sorts on `absolute_g_mag` alone. Null unless the star has `g_mag_from_hip` and a parallax. */
    absolute_g_mag_from_hip: Schemas['AbsoluteMagnitude'] | null
  }
  /** A magnitude as a catalog publishes it, never converted. The star's `source` names the catalog and record. */
  Magnitude: {
    value: number
    unit: 'mag'
    /** The one-sigma error as the catalog publishes it; null when it publishes none, or when the nearby-stars table does not carry it (see the field). */
    uncertainty: Schemas['SymmetricUncertainty'] | null
  }
  /** A magnitude or color the API computes from published values, not one a catalog publishes. The field that holds it states the method. */
  DerivedMagnitude: {
    value: number
    unit: 'mag'
    /** One sigma, propagated to first order from the published errors of the inputs. Null when an input's error is not available (see the field). */
    uncertainty: Schemas['SymmetricUncertainty'] | null
  }
  /** An absolute magnitude the API derives from an apparent magnitude and a parallax. */
  AbsoluteMagnitude: Schemas['DerivedMagnitude'] & {
    /** The parallax's share of the uncertainty alone, `5 / ln(10) * sigma_parallax / parallax` (about `2.1715 / parallax_over_error`). It is given even when G's error is not, and is then usually most of the full uncertainty: Gaia G errors here are under 0.004 mag for nine stars in ten, while the parallax share is about 0.0075 mag for the median GCNS star. Null when the parallax has no published error. */
    parallax_uncertainty: Schemas['SymmetricUncertainty'] | null
  }
  NearbyMetadata: {
    api_version: 'v1'
    generated_at: string
    resolution: Schemas['Resolution']
    target: Schemas['ObjectSummary']
    catalogs: Schemas['Catalog'][]
    center: Schemas['NearbyCenter']
    query: {
      radius: {
        value: number
        unit: 'pc' | 'ly'
        /** In parsecs. */
        pc: number
      }
      /** Whether only stars with known planets were returned. */
      has_planets: boolean
    }
    coverage: Schemas['Coverage']
    page: Schemas['Page']
  }
  /** The star in the nearby-stars table that stands for an object. */
  NearbyCenter: {
    object: Schemas['ObjectSummary']
    /** `host_star` when the object asked for is a planet, so the star it orbits stands in for it. */
    via: ('target' | 'host_star') | (string & {})
    /** Null for the Sun. */
    position: Schemas['StarPosition'] | null
    distance_from_sun: Schemas['Distance']
    source: Schemas['Source']
  }
  /** The nearby-stars table covers a sphere of `volume_radius_pc` around the Sun. `sphere_inside_volume` is false when part of the search sphere lies beyond it, so stars there are missing from the results. */
  Coverage: {
    volume_radius_pc: number
    sphere_inside_volume: boolean
  }
  /** Results come in pages, in a fixed order. */
  Page: {
    limit: number
    /** How many results the query has across all pages. */
    total: number
    /** Pass as `cursor` to get the next page. Null on the last page. */
    next_cursor: string | null
  }
  OutsideCoverageError: {
    error: {
      code: 'outside_coverage'
      message: string
    }
  }
  PointNearbyResponse: {
    data: Schemas['NearbyStar'][]
    metadata: Schemas['PointNearbyMetadata']
  }
  PointNearbyMetadata: {
    api_version: 'v1'
    generated_at: string
    center: Schemas['PointCenter']
    query: {
      ra: number
      dec: number
      distance: {
        value: number
        unit: 'pc' | 'ly'
        /** In parsecs. */
        pc: number
      }
      radius: {
        value: number
        unit: 'pc' | 'ly'
        /** In parsecs. */
        pc: number
      }
      /** Whether only stars with known planets were returned. */
      has_planets: boolean
    }
    coverage: Schemas['Coverage']
    page: Schemas['Page']
    catalogs: Schemas['Catalog'][]
  }
  /** The point the search is centered on, as given (its uncertainty is null). */
  PointCenter: {
    position: Schemas['StarPosition']
    distance_from_sun: Schemas['Distance']
  }
  DistanceBetweenResponse: {
    /** `distance` is the straight-line distance between the two stars, derived from their parallaxes (see Distance). */
    data: {
      distance: Schemas['Distance']
      from: Schemas['NearbyCenter']
      to: Schemas['NearbyCenter']
    }
    metadata: Schemas['DistanceBetweenMetadata']
  }
  DistanceBetweenMetadata: {
    api_version: 'v1'
    generated_at: string
    resolution: {
      from: Schemas['Resolution']
      to: Schemas['Resolution']
    }
    catalogs: Schemas['Catalog'][]
  }
  ResolveResponse: {
    /** One entry per identifier sent, in the same order. */
    data: Schemas['ResolveEntry'][]
    metadata: Schemas['ResolveMetadata']
  }
  /** What one identifier resolved to. */
  ResolveEntry: Schemas['ResolvedIdentifier'] | Schemas['AmbiguousIdentifier'] | Schemas['UnknownIdentifier'] | Schemas['InvalidIdentifier']
  ResolvedIdentifier: {
    /** The identifier as sent. */
    query: string
    status: 'resolved'
    object: Schemas['ObjectSummary']
    /** The object's position, as `GET /objects/{identifier}` gives it: as published, at the epoch stated, with no proper motion applied. Null when no hosted catalog gives one. */
    position: Schemas['Position'] | null
    resolution: Schemas['Resolution']
  }
  AmbiguousIdentifier: {
    query: string
    status: 'ambiguous'
    message: string
    /** The objects it could name. Resolve one by its id. */
    candidates: Schemas['Candidate'][]
  }
  UnknownIdentifier: {
    query: string
    status: 'not_found'
    message: string
    /** For a name or designation: objects whose names look like it, most alike first, up to 5. Suggestions, not matches: resolve one by its id. */
    suggestions?: Schemas['Suggestion'][]
  }
  InvalidIdentifier: {
    query: string
    status: 'invalid'
    message: string
  }
  ResolveMetadata: {
    api_version: 'v1'
    generated_at: string
    counts: {
      resolved: number
      ambiguous: number
      not_found: number
      invalid: number
    }
    /** The catalogs the identifiers were matched in, and those the positions come from. */
    catalogs: Schemas['Catalog'][]
  }
  UnsupportedMediaTypeError: {
    error: {
      code: 'unsupported_media_type'
      message: string
    }
  }
  ResolveRequest: {
    identifiers: string[]
  }
  HierarchyResponse: {
    data: Schemas['HierarchyLink'][]
    metadata: Schemas['HierarchyMetadata']
  }
  /** One link in SIMBAD's hierarchy, seen from the target. */
  HierarchyLink: {
    object: Schemas['ObjectSummary']
    /** SIMBAD's membership probability, in percent, as published. Null when SIMBAD gives none. A handful of SIMBAD links carry values above 100; they are passed through unchanged. */
    membership: number | null
    /** The paper that established the link. */
    reference: Schemas['Reference'] | null
    source: Schemas['Source']
  }
  HierarchyMetadata: {
    api_version: 'v1'
    generated_at: string
    resolution: Schemas['Resolution']
    target: Schemas['ObjectSummary']
    catalogs: Schemas['Catalog'][]
    page: Schemas['Page']
  }
  SolutionsResponse: {
    data: Schemas['Solution'][]
    metadata: Schemas['SolutionsMetadata']
  }
  /** One published parameter set. */
  Solution: {
    /** `planet`: a planet's orbital and physical parameters from one paper. `star`: a host star's parameters from one paper. */
    kind: ('planet' | 'star') | (string & {})
    /** The planet or star, as the archive names it. */
    name: string
    /** The paper the parameter set comes from. */
    reference: Schemas['Reference'] | null
    /** Whether the archive uses this set as the planet's default. Null for star sets, which the archive doesn't rank. */
    default: boolean | null
    /** Publication month, as the archive gives it. */
    published: string | null
    /** The values this paper reports. Each measurement's `reference` is the paper; a star set's distance has its own reference. `source` names the catalog and release but no `record`: the archive's per-paper rows have no published key, so a set is identified by `name` and `reference`. (`/catalogs/nasa-exoplanet-archive/records/{name}` is the composite row, which holds the values `GET /objects/{identifier}` shows, not these.) */
    measurements: Schemas['Measurement'][]
  }
  SolutionsMetadata: {
    api_version: 'v1'
    generated_at: string
    resolution: Schemas['Resolution']
    target: Schemas['ObjectSummary']
    catalogs: Schemas['Catalog'][]
  }
  SystemResponse: {
    data: {
      /** The system the stars belong to. Null for a single star. */
      system: Schemas['StarSystem'] | null
      /** The system's stars, by membership then name; a single star when there is no system. */
      stars: Schemas['SystemStar'][]
      /** Planets that orbit the system as a whole: circumbinary planets, or planets the NASA Exoplanet Archive lists under the system's name rather than one of its stars. */
      system_planets: Schemas['Planet'][]
    }
    metadata: Schemas['SystemMetadata']
  }
  /** The object SIMBAD uses for the system: a multiple-star object, or the star its components are filed under. */
  StarSystem: {
    object: Schemas['ObjectSummary']
    measurements: Schemas['Measurement'][]
  }
  /** One star of the system, with its measurements and planets. */
  SystemStar: {
    object: Schemas['ObjectSummary']
    /** SIMBAD's membership probability for the star in the system, in percent, as published. Null for a single star, or when SIMBAD gives none. */
    membership: number | null
    /** The paper that places the star in the system. Null for a single star. */
    reference: Schemas['Reference'] | null
    measurements: Schemas['Measurement'][]
    /** Planets that orbit this star, ordered by orbital period. */
    planets: Schemas['Planet'][]
  }
  SystemMetadata: {
    api_version: 'v1'
    generated_at: string
    resolution: Schemas['Resolution']
    target: Schemas['ObjectSummary']
    catalogs: Schemas['Catalog'][]
    /** How the system was reached from the target: `target` (it is the star or the system), `host_star` (it is a planet, so its host star was used), `parent` (it is a star that SIMBAD places in a stellar object, the system). A planet whose host is in a system gives `host_star`. */
    found_by: ('target' | 'host_star' | 'parent') | (string & {})
    /** True when the system has more than 50 stars and only the first 50 are listed. */
    stars_truncated: boolean
  }
  NotASystemError: {
    error: {
      code: 'not_a_system'
      message: string
    }
  }
  SkyConeResponse: {
    data: Schemas['ConeMatch'][]
    metadata: Schemas['SkyConeMetadata']
  }
  /** An object within the cone, with the position it was matched on. */
  ConeMatch: {
    object: Schemas['ObjectSummary']
    /** Derived: the great-circle angle from the center to `position`. No uncertainty is given; `position.uncertainty` is the position's own. */
    separation: {
      value: number
      unit: 'arcsec'
    }
    position: Schemas['ConePosition']
    source: Schemas['Source']
  }
  /** The position an object was matched on, as its catalog publishes it. */
  ConePosition: {
    ra: number
    dec: number
    unit: 'deg'
    frame: string | null
    /** The epoch of the position, as a Julian year. SIMBAD positions are at J2000; no proper motion is applied to any position. */
    epoch: number | null
    /** The published error ellipse, in mas, when there is one. */
    uncertainty: Schemas['ErrorEllipse'] | null
    /** SIMBAD's position quality, A (best) to E. */
    quality: string | null
    /** The paper the position comes from. */
    reference: Schemas['Reference'] | null
  }
  SkyConeMetadata: {
    api_version: 'v1'
    generated_at: string
    center: {
      ra: number
      dec: number
      unit: 'deg'
      frame: 'ICRS'
    }
    query: {
      radius: {
        value: number
        unit: 'arcsec' | 'arcmin' | 'deg'
        /** The radius in degrees. */
        deg: number
      }
    }
    page: Schemas['Page']
    catalogs: Schemas['Catalog'][]
  }
  ObjectConeResponse: {
    data: Schemas['ConeMatch'][]
    metadata: Schemas['ObjectConeMetadata']
  }
  ObjectConeMetadata: {
    api_version: 'v1'
    generated_at: string
    resolution: Schemas['Resolution']
    target: Schemas['ObjectSummary']
    catalogs: Schemas['Catalog'][]
    /** The position the cone is drawn on: the target's SIMBAD position (J2000), the same kind as almost every position searched, or the target's own position when SIMBAD has none. */
    center: {
      ra: number
      dec: number
      unit: 'deg'
      frame: string | null
      epoch: number | null
      source: Schemas['Source']
    }
    query: {
      radius: {
        value: number
        unit: 'arcsec' | 'arcmin' | 'deg'
        /** The radius in degrees. */
        deg: number
      }
    }
    page: Schemas['Page']
  }
  NoPositionError: {
    error: {
      code: 'no_position'
      message: string
    }
  }
  CatalogsResponse: {
    data: Schemas['CatalogSummary'][]
    metadata: Schemas['CatalogsMetadata']
  }
  /** A hosted catalog. `release` is its active release, the one the API reads now; it is null while a catalog has none. `license` is null when the publisher states none. */
  CatalogSummary: Schemas['Catalog'] & {
    /** What the catalog contains. */
    description: string | null
    /** How much of the catalog Arcosmos holds. `full`: every row of the release, so a record missing here is missing from the catalog. `subset`: part of it (some columns or rows); `tables` says which columns. `on_demand`: fetched from the publisher when a request needs it. */
    hosting: ('full' | 'subset' | 'on_demand') | (string & {})
  }
  CatalogsMetadata: {
    api_version: 'v1'
    generated_at: string
  }
  CatalogResponse: {
    data: Schemas['CatalogDetail']
    metadata: Schemas['CatalogsMetadata']
  }
  /** A hosted catalog. `release` is its active release, the one the API reads now; it is null while a catalog has none. `license` is null when the publisher states none. */
  CatalogDetail: Schemas['CatalogSummary'] & {
    /** Every release Arcosmos has loaded, newest first. */
    releases: Schemas['CatalogRelease'][]
    /** The tables and columns of the active release; empty when there is none. */
    tables: Schemas['CatalogTable'][]
  }
  /** One release of a catalog: a version of its data, loaded as a whole. */
  CatalogRelease: {
    /** The value `source.release` carries. Catalogs without numbered releases are named by date: the day the data was retrieved, or for SIMBAD the date of the newest change the harvest holds. A release Arcosmos derives names the releases it was built from. */
    id: string
    /** `active`: the release the API reads now (a catalog has at most one). `superseded`: served earlier and replaced by a newer release; values citing it came from that older data. `loading`: being loaded, not served yet. `failed`: a load that failed and was never served. */
    status: ('active' | 'superseded' | 'loading' | 'failed') | (string & {})
    /** When the data was retrieved from the publisher. Null for a release Arcosmos derives from other catalogs (see `derived_from`). */
    retrieved_at: string | null
    /** When the publisher released this version; null when it does not say. */
    published_at: string | null
    /** When the API started serving the release; null if it never did. */
    activated_at: string | null
    /** For a catalog Arcosmos builds from others, the releases this one was built from. Cite those catalogs. Empty for a release retrieved from its publisher. */
    derived_from: Schemas['ReleaseRef'][]
  }
  /** A release of a catalog. `GET /catalogs/{catalog}` describes it. */
  ReleaseRef: {
    catalog: string
    release: string
  }
  CatalogTable: {
    /** The table's name within the catalog: the publisher's own table name where it has several (`pscomppars`, `basic`). */
    name: string
    /** How many rows the release holds. */
    rows: number | null
    /** The table's columns, in the catalog's order. */
    columns: Schemas['CatalogColumn'][]
  }
  /** A column of a catalog table, documented as the catalog publishes it. */
  CatalogColumn: {
    /** The column name, as the catalog publishes it. */
    name: string
    /** The catalog's description of the column. Null when it publishes none. */
    description: string | null
    /** The unit as the catalog writes it (`days`, `mas.yr-1`, `Earth Mass`). Measurements in other responses write units one way for every catalog (`d`, `mas/yr`, `M_earth`); the value is the same. Null for a dimensionless column or a label. */
    unit: string | null
    /** The IVOA Unified Content Descriptor the catalog assigns, saying what kind of quantity the column holds. Null when it assigns none. */
    ucd: string | null
    /** The type the catalog declares: a Fortran format for VizieR catalogs (`F9.3` is 9 characters with 3 decimals, `I4` an integer, `A6` text), a VOTable datatype for TAP services (`double`, `int`, `char`). Null for a column Arcosmos computes. */
    datatype: string | null
    /** False when the catalog serves the column but leaves it out of its published schema, so it has no description or unit. */
    documented: boolean
    /** The range of values the catalog declares for the column, in its unit. Set only when the catalog declares one. */
    limits?: {
      min: number | null
      max: number | null
    }
  }
  NotFoundError: {
    error: {
      code: 'not_found'
      message: string
    }
  }
  CatalogRowResponse: {
    data: Schemas['CatalogRow']
    metadata: Schemas['CatalogRowMetadata']
  }
  /** One record of a catalog, exactly as the active release holds it. */
  CatalogRow: {
    source: Schemas['Source']
    /** The table's name within the catalog: the publisher's own table name where it has several (`pscomppars`, `basic`). `GET /catalogs/{id}` documents its columns in full. */
    table: string
    /** The column the record key matched. */
    key_column: string
    /** Every column of the record, in the catalog's order, empty values included. For a record with several rows, its first row. */
    columns: Schemas['RowValue'][]
    /** Set for catalogs whose records span several rows: JMDC, where a record is a star with one row per published measurement. Every row of the record, in the catalog's order, each written like `columns`. */
    rows?: Schemas['RowValue'][][]
  }
  /** One column of a record, with the unit and description the catalog gives it. */
  RowValue: {
    /** The column name, as the catalog publishes it. */
    name: string
    /** The value as stored, never converted. Null where the catalog leaves it empty. Integers too large for a float64 to hold exactly (64-bit ids) and exact decimals are strings. */
    value: string | number | boolean | null
    /** The unit as the catalog writes it (`days`, `mas.yr-1`, `Earth Mass`). Measurements in other responses write units one way for every catalog (`d`, `mas/yr`, `M_earth`); the value is the same. Null for a dimensionless column or a label. */
    unit: string | null
    /** The catalog's description of the column. Null when it publishes none. */
    description: string | null
  }
  CatalogRowMetadata: {
    api_version: 'v1'
    generated_at: string
    /** The catalog the record comes from, with its license and citation. */
    catalogs: Schemas['Catalog'][]
  }
  CatalogConeResponse: {
    data: Schemas['CatalogConeRow'][]
    metadata: Schemas['CatalogConeMetadata']
  }
  /** One row of the catalog within the cone. */
  CatalogConeRow: {
    object: Schemas['ObjectSummary']
    /** Derived: the great-circle angle from the center to the row's `ra` and `dec`, as published (Gaia DR3's are at epoch J2016). */
    separation: {
      value: number
      unit: 'arcsec'
    }
    source: Schemas['Source']
    /** Every column of the row, as published, by name: the values `GET /catalogs/{id}/records/{key}` gives. `metadata.columns` documents each. 64-bit integers are strings. */
    values: { [key: string]: string | number | boolean | null }
  }
  CatalogConeMetadata: {
    api_version: 'v1'
    generated_at: string
    center: {
      ra: number
      dec: number
      unit: 'deg'
      frame: 'ICRS'
    }
    query: {
      radius: {
        value: number
        unit: 'arcsec' | 'arcmin' | 'deg'
        /** The radius in degrees. */
        deg: number
      }
      g_mag_min: {
        /** The value as given. */
        value: number
        /** The unit as given. */
        unit: 'mag'
        /** The value in mag, the unit it is compared in. */
        mag: number
      } | null
      g_mag_max: {
        /** The value as given. */
        value: number
        /** The unit as given. */
        unit: 'mag'
        /** The value in mag, the unit it is compared in. */
        mag: number
      } | null
      parallax_min: {
        /** The value as given. */
        value: number
        /** The unit as given. */
        unit: 'mas' | 'arcsec'
        /** The value in mas, the unit it is compared in. */
        mas: number
      } | null
      parallax_max: {
        /** The value as given. */
        value: number
        /** The unit as given. */
        unit: 'mas' | 'arcsec'
        /** The value in mas, the unit it is compared in. */
        mas: number
      } | null
      parallax_over_error_min: number | null
    }
    /** The columns of `values`, in the catalog's order. */
    columns: Schemas['CatalogConeColumn'][]
    page: Schemas['CatalogConePage']
    /** The catalog searched, and those that name the objects its rows link to. */
    catalogs: Schemas['Catalog'][]
  }
  CatalogConeColumn: {
    name: string
    unit: string | null
    description: string | null
  }
  CatalogConePage: {
    limit: number
    /** Pass as `cursor` for the next page. Null once the cone has no more rows; a page with fewer rows than `limit`, even none, can still have one. */
    next_cursor: string | null
  }
  ExoplanetSearchResponse: {
    data: Schemas['Exoplanet'][]
    metadata: Schemas['ExoplanetSearchMetadata']
  }
  /** A planet found by the search. `source` is the archive row it was read from. */
  Exoplanet: {
    /** The planet's name in the NASA Exoplanet Archive (`pl_name`), which `sort=name` orders by. */
    name: string
    /** The planet's Arcosmos object, whose `canonical_name` may differ from the archive's name. Request it from `/objects/{identifier}` by id for its identifiers and every catalog's data. Null only while identity sync has not linked this row yet. */
    object: Schemas['ObjectSummary'] | null
    /** The star (or other object) the planet orbits. */
    host: {
      /** The host's name in the archive (`hostname`). */
      name: string | null
      /** The Arcosmos object the planet orbits (its `orbits` relation, which identity sync builds from the archive's host name). Null when no host is linked. */
      object: Schemas['ObjectSummary'] | null
    }
    /** The system's distance from the Sun (`sy_dist`), as the archive publishes it in this planet's row: the value `distance_min`, `distance_max` and `sort=distance` use. Null when the archive has none. */
    system_distance: Schemas['Measurement'] | null
    /** Derived: the host's distance from the Sun in parsecs, with its method and the measurement it came from: the value `host_distance_min`, `host_distance_max` and `sort=host_distance` use. It is the one `GET /objects/{identifier}` gives the host in `derived` (see the Object schema's `derived`), except that Gaia DR4's parallaxes aren't read: where `inputs` name neither `simbad` nor `literature`, or this is null, that route may give a distance from one. It can differ from `system_distance`, which is as the archive publishes it. Null when no catalog gives the host a usable parallax or a distance, or no host is linked. */
    host_distance: Schemas['DerivedValue'] | null
    /** Every value the archive publishes for the planet, as `GET /objects/{identifier}` returns them: orbit, radius, mass (`minimum_mass` when it is M sin i), equilibrium temperature, insolation, and discovery. A value the archive calculated rather than took from a paper has the reference "Calculated Value". */
    measurements: Schemas['Measurement'][]
    source: Schemas['Source']
  }
  ExoplanetSearchMetadata: {
    api_version: 'v1'
    generated_at: string
    query: Schemas['ExoplanetQuery']
    page: Schemas['Page']
    catalogs: Schemas['Catalog'][]
  }
  /** The search as applied: every parameter, null when not given, defaults filled in. A physical bound is echoed as given and in the unit it is compared in, under that unit's name: `{ "value": 50, "unit": "ly", "pc": 15.33 }`. */
  ExoplanetQuery: {
    distance_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'pc' | 'ly'
      /** The value in pc, the unit it is compared in. */
      pc: number
    } | null
    distance_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'pc' | 'ly'
      /** The value in pc, the unit it is compared in. */
      pc: number
    } | null
    host_distance_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'pc' | 'ly'
      /** The value in pc, the unit it is compared in. */
      pc: number
    } | null
    host_distance_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'pc' | 'ly'
      /** The value in pc, the unit it is compared in. */
      pc: number
    } | null
    radius_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'R_earth' | 'R_jup'
      /** The value in R_earth, the unit it is compared in. */
      R_earth: number
    } | null
    radius_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'R_earth' | 'R_jup'
      /** The value in R_earth, the unit it is compared in. */
      R_earth: number
    } | null
    mass_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'M_earth' | 'M_jup'
      /** The value in M_earth, the unit it is compared in. */
      M_earth: number
    } | null
    mass_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'M_earth' | 'M_jup'
      /** The value in M_earth, the unit it is compared in. */
      M_earth: number
    } | null
    mass_basis: ('mass' | 'msini' | 'mass_radius_relation')[] | null
    orbital_period_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'd' | 'h' | 'yr'
      /** The value in d, the unit it is compared in. */
      d: number
    } | null
    orbital_period_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'd' | 'h' | 'yr'
      /** The value in d, the unit it is compared in. */
      d: number
    } | null
    equilibrium_temperature_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'K'
      /** The value in K, the unit it is compared in. */
      K: number
    } | null
    equilibrium_temperature_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'K'
      /** The value in K, the unit it is compared in. */
      K: number
    } | null
    insolation_flux_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'S_earth'
      /** The value in S_earth, the unit it is compared in. */
      S_earth: number
    } | null
    insolation_flux_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'S_earth'
      /** The value in S_earth, the unit it is compared in. */
      S_earth: number
    } | null
    discovery_method: ('transit' | 'radial_velocity' | 'microlensing' | 'imaging' | 'transit_timing_variations' | 'eclipse_timing_variations' | 'orbital_brightness_modulation' | 'pulsar_timing' | 'astrometry' | 'pulsation_timing_variations' | 'disk_kinematics')[] | null
    discovery_year_min: number | null
    discovery_year_max: number | null
    calculated: 'include' | 'exclude'
    sort: 'distance' | 'name' | 'radius' | 'mass' | 'orbital_period' | 'equilibrium_temperature' | 'insolation_flux' | 'discovery_year' | 'host_distance'
    order: 'asc' | 'desc'
  }
  ExoplanetCandidateSearchResponse: {
    data: Schemas['ExoplanetCandidate'][]
    metadata: Schemas['ExoplanetCandidateSearchMetadata']
  }
  /** One of Gaia DR4's exoplanet candidates: a companion Gaia found by its star's motion, a transit or a radial velocity, with the solutions it rests on. A candidate, not a confirmed planet: it is never an object of its own, nor listed by `GET /exoplanets` or `GET /objects/{identifier}/planets`. `source` is its row of the list. */
  ExoplanetCandidate: {
    /** ESA's candidate id (`gaia_candidate_id`). */
    id: string
    /** How Gaia found it, from the id's prefix: `astrometry` (Gaia-ASOI), `transit` (Gaia-TROI) or `radial_velocity` (Gaia-RVOI). */
    method: ('astrometry' | 'transit' | 'radial_velocity') | (string & {})
    /** The name the planet was confirmed under (`gaia_confirmed_id`), as published. */
    confirmed_as: string | null
    /** The known system the source belongs to (`known_system`), as published. */
    known_system: string | null
    /** The criteria that selected it (`origin`, split at semicolons), as ESA writes them: such as `ExoProba`, `LowmassProba`, `PDark`, `M2Upper`, `KnownOrbit`, `Gaia DR3`, `Gaia DR4`. */
    selected_by: string[]
    /** The solution types it rests on (`solution_type`, split at semicolons). A type starting `DR3` is a Gaia DR3 solution, which Arcosmos doesn't host. */
    solution_types: string[]
    /** The words of ESA's `comments` that aren't candidate ids, as published: the kind of false positive a candidate was discarded as (`REJECTED`, `SPURIOUS`, `SB1`, `SB2`, `DIB`, `SIB`, ...), or `REVIEW`. Empty for a candidate ESA raised no doubt about. */
    flags: string[]
    /** Other candidates ESA's `comments` names: the same source's candidate by another method. */
    related_candidates: string[]
    /** ESA's `comments`, as published. */
    comments: string | null
    /** The object the candidate's source is, as `GET /objects/{identifier}` resolves its Gaia DR4 designation: the stored object its Gaia DR3 counterpart names, else the DR4 source as an object of its own. */
    host: Schemas['ObjectSummary'] | null
    /** The candidate's source in Gaia DR4. */
    gaia_source: {
      designation: string
      /** The source's probable Gaia DR3 counterpart, as `GET /objects/{identifier}` links the two: ESA's cross-match (`dr3_source_id`), else the DR3 source of the same number where, moved to DR4's epoch, it lies within 1" of this source and their G magnitudes are within 1. Null when there is neither. */
      dr3_designation: string | null
      /** How `dr3_designation` was found: `dr3_neighbourhood`, ESA's cross-match; `same_source_id_and_position`, the same number confirmed by position and brightness. Null when `dr3_designation` is. */
      dr3_matched_by: ('dr3_neighbourhood' | 'same_source_id_and_position') | null | (string & {})
      position: Schemas['Position'] | null
      /** The source's Gaia DR4 values as `GET /objects/{identifier}` gives them: parallax, the parallax zero-point, magnitudes, RUWE and class probabilities. ESA leaves gaia_source's parallax empty for some orbital solutions; the solution's own parallax is in `solutions`. */
      measurements: Schemas['Measurement'][]
    }
    /** The parallax `distance_max` and `sort=distance` use, as published, with no zero-point correction: gaia_source's, else that of the first solution in `solution_types` that has one (`basis` names its type, and `source` its record). ESA leaves gaia_source's parallax empty for many sources with an orbital solution. Null when neither has one. */
    parallax: Schemas['Measurement'] | null
    /** Gaia DR4's orbital and transit solutions for the source, in table order. */
    solutions: Schemas['ExoplanetCandidateSolution'][]
    masses: Schemas['ExoplanetCandidateMasses'][]
    validation: Schemas['ExoplanetCandidateValidation'][]
    source: Schemas['Source']
  }
  /** One Gaia DR4 solution for the candidate's source. `source.record` is the record of every row the table has for the source, which `GET /catalogs/{id}/records/{key}` gives with all of its columns. */
  ExoplanetCandidateSolution: {
    /** The Gaia DR4 table the solution is a row of. */
    table: ('nss_two_body_orbit' | 'nss_two_body_orbit_supp' | 'nss_multiple_orbits' | 'nss_multiple_orbits_supp' | 'vari_planetary_transit') | (string & {})
    /** The solution's type as ESA writes it (`Orbital`, `OrbitalAlternative`, `SB1`, ...); null for a transit. */
    solution_type: string | null
    /** The solution's values as published, each with its error: the orbit's period, eccentricity, inclination, argument of periastron, longitude of the ascending node, the photocentre's semi-major axis (an angle, in mas), the primary's radial-velocity semi-amplitude, and the solution's own parallax; a second orbit's with `basis` saying so; or a transit's period and duration. */
    measurements: Schemas['Measurement'][]
    source: Schemas['Source']
  }
  /** One row of Gaia DR4's nss_masses for the candidate's source. */
  ExoplanetCandidateMasses: {
    /** Which solutions the masses were derived from, as ESA writes it (`ORBITAL_M1`, `SB1_M1`, ...). */
    combination_method: string | null
    /** The companion's `mass` (m2) with its 16th and 84th percentiles; where ESA gives no single mass, a lower and an upper limit (`m2_lower`, `m2_upper`), each noted with what it is; the primary's `host_mass` (m1); and ESA's probabilities that the companion is less massive than 20 and 80 Jupiter masses. Each note carries ESA's warning flags. */
    measurements: Schemas['Measurement'][]
    source: Schemas['Source']
  }
  /** ESA's validation of an orbital solution (the nss_orbital_alternative_validation_criteria tables). Fields the table lacks are null. */
  ExoplanetCandidateValidation: {
    table: ('nss_orbital_alternative_validation_criteria_k1_a0' | 'nss_orbital_alternative_validation_criteria_k1_a23' | 'nss_orbital_alternative_validation_criteria_k2_a0') | (string & {})
    solution_type: string | null
    /** Whether ESA puts the solution in its strict sample. */
    strict_sample: boolean | null
    /** Whether ESA puts the solution in its gold sample. */
    gold_sample: boolean | null
    /** The companion mass range (by its dark-companion mass) ESA's mixture model places it in. */
    tier: string | null
    /** Whether ESA finds the companion may be a white dwarf. */
    white_dwarf_candidate: boolean | null
    /** The companion's dark-inversion `mass` (m2_dark, in Jupiter masses), where the table has one. */
    measurements: Schemas['Measurement'][]
    source: Schemas['Source']
  }
  ExoplanetCandidateSearchMetadata: {
    api_version: 'v1'
    generated_at: string
    query: Schemas['ExoplanetCandidateQuery']
    page: Schemas['Page']
    catalogs: Schemas['Catalog'][]
  }
  /** The search as applied: every parameter, null when not given, defaults filled in. */
  ExoplanetCandidateQuery: {
    method: ('astrometry' | 'transit' | 'radial_velocity')[] | null
    flagged: 'include' | 'exclude'
    confirmed: 'include' | 'exclude' | 'only'
    distance_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'pc' | 'ly'
      /** The value in pc, the unit it is compared in. */
      pc: number
    } | null
    sort: 'id' | 'distance'
    order: 'asc' | 'desc'
  }
  ExoplanetCandidateResponse: {
    data: Schemas['ExoplanetCandidate']
    metadata: Schemas['ExoplanetCandidateMetadata']
  }
  ExoplanetCandidateMetadata: {
    api_version: 'v1'
    generated_at: string
    catalogs: Schemas['Catalog'][]
  }
  ObjectExoplanetCandidatesResponse: {
    data: Schemas['ExoplanetCandidate'][]
    metadata: Schemas['ObjectExoplanetCandidatesMetadata']
  }
  ObjectExoplanetCandidatesMetadata: {
    api_version: 'v1'
    generated_at: string
    resolution: Schemas['Resolution']
    target: Schemas['ObjectSummary']
    catalogs: Schemas['Catalog'][]
  }
  ClassificationsResponse: {
    data: Schemas['Classification'][]
    metadata: Schemas['ClassificationsMetadata']
  }
  /** One type SIMBAD assigns the object, from one origin. `source.record` is the SIMBAD object (oid) it is assigned to. */
  Classification: {
    /** SIMBAD's code for the type, as published, less the trailing spaces a handful of its rows carry (`*  `). */
    otype: string
    /** The type as SIMBAD's vocabulary defines it, with its place in the hierarchy and the canonical type it maps to. Null for the few codes SIMBAD uses but its vocabulary doesn't define (`C?*`, `---`; about 7,000 of its 51 million classifications). */
    definition: Schemas['SimbadType'] | null
    /** Whether this is SIMBAD's main type for the SIMBAD object `source.record` (see `metadata.current_types.simbad_main`). The main type is nearly always among an object's classifications, and is marked on each origin it appears with. */
    main: boolean
    origin: Schemas['ClassificationOrigin']
    source: Schemas['Source']
  }
  /** One of SIMBAD's object types, from its type vocabulary (SIMBAD's `otypedef` table). */
  SimbadType: {
    /** SIMBAD's code for the type. */
    otype: string
    /** SIMBAD's short name for the type. */
    label: string
    /** What the type is, in SIMBAD's words. */
    description: string
    /** SIMBAD's note on the type, such as what it includes. Null when it gives none. */
    comment: string | null
    /** Whether the type means "possibly X" rather than X (`WR?`, `Pl?`). Each candidate type stands for one confirmed type, `candidate_for`. */
    candidate: boolean
    /** For a candidate type, the code of the type it is a candidate for. Null for other types. */
    candidate_for: string | null
    /** The type's place in SIMBAD's hierarchy: the codes from the most general type down to this one, as SIMBAD publishes it (`* > Ma* > sg* > s*b > WR*`, split). A candidate type shares the path of the type it is a candidate for, so its last code is `candidate_for`. Empty for the two types SIMBAD leaves out of its hierarchy, `?` (unknown) and `var` (variable). */
    path: string[]
    /** The Arcosmos canonical type this SIMBAD type maps to, as `object_type` gives it; `GET /types` lists the canonical types and what maps to each. Null for candidate types and for types that say how an object was detected rather than what it is (radio, infrared or X-ray source, ...). An object whose main type is a candidate can still be typed, by what its confirmed types share with it (see `GET /types`). */
    canonical_type: ('star' | 'brown_dwarf' | 'multiple_star' | 'planet' | 'star_cluster' | 'stellar_association' | 'nebula' | 'galaxy' | 'galaxy_group' | 'galaxy_cluster' | 'black_hole' | 'transient') | null | (string & {})
  }
  /** Where SIMBAD says a type came from: its text as published, and the same parsed. */
  ClassificationOrigin: {
    /** SIMBAD's text for where the type came from, exactly as published. Null when SIMBAD gives none. */
    published: string | null
    /**
     * Which of SIMBAD's forms the text takes, and so which fields are set:
     *
     * - `identifier`: `from id X`, the type comes with one of the object's identifiers, `X` (for example, an IRAS designation goes with an infrared source). Some add ` ; bibcode=B`, a paper, given in `reference`.
     * - `reference`: `from bibcode ; bibcode=B`, the type comes from the paper `B`.
     * - `basic_data`: `from basic data`, SIMBAD attributes the type to its basic data for the object rather than to an identifier or a paper.
     * - `unstated`: SIMBAD gives no origin.
     * - `other`: text in none of these forms (about 0.05% of SIMBAD's, such as `from DR1 id Gaia ...`). Read `published`; a bibcode at its end is still given in `reference`.
     */
    kind: ('identifier' | 'reference' | 'basic_data' | 'unstated' | 'other') | (string & {})
    /** The identifier the type came with. Set only when `kind` is `identifier`. */
    identifier: {
      /** The identifier as `GET /objects/{identifier}` lists it: padding collapsed and SIMBAD's class markers (`NAME`, `V*`, `*`) dropped. */
      identifier: string
      /** The identifier as the origin text writes it. */
      published: string
      /** The kind of identifier, as `GET /objects/{identifier}` names it: `name`, `variable_star`, `bayer_flamsteed`, `gaia_dr3`, or otherwise the catalog acronym, lowercased (`2mass`, `iras`). */
      namespace: string
    } | null
    /** The paper SIMBAD cites for the type (its `bibcode=`). Null when the text names none. */
    reference: Schemas['Reference'] | null
  }
  ClassificationsMetadata: {
    api_version: 'v1'
    generated_at: string
    resolution: Schemas['Resolution']
    target: Schemas['ObjectSummary']
    catalogs: Schemas['Catalog'][]
    current_types: Schemas['CurrentTypes']
  }
  /** The types the object carries now, for context. */
  CurrentTypes: {
    /** Arcosmos's type for the object. */
    canonical: {
      /** The object's canonical type, as `target.object_type` and `GET /objects/{identifier}` give it. Null when no source gives it a type Arcosmos maps: a SIMBAD candidate main type such as `Pl?` maps to none, unless one of the object's confirmed SIMBAD types maps to what it is a candidate for. */
      type: ('star' | 'brown_dwarf' | 'multiple_star' | 'planet' | 'star_cluster' | 'stellar_association' | 'nebula' | 'galaxy' | 'galaxy_group' | 'galaxy_cluster' | 'black_hole' | 'transient') | null | (string & {})
      /** The catalog that set it, and that catalog's active release. Null with the type. When it is `simbad`, the type is derived from SIMBAD's main type: the first `simbad_main` entry's `canonical_type`, or for a candidate main type, the canonical type of what it is a candidate for (`candidate_for`), which one of the object's confirmed types shares (`GET /types` explains). */
      source: Schemas['Source'] | null
    }
    /** SIMBAD's main type for the object (its `basic.otype`), one per SIMBAD record: one entry, or none when SIMBAD doesn't list the object. Should Arcosmos find two of SIMBAD's objects to be one, each record's main type is listed, most confident match first. */
    simbad_main: {
      /** SIMBAD's code for the main type. Null when SIMBAD gives the object none. */
      otype: string | null
      /** The main type as SIMBAD's vocabulary defines it. Null when `otype` is null or not defined there. */
      definition: Schemas['SimbadType'] | null
      source: Schemas['Source']
    }[]
  }
  TypesResponse: {
    data: {
      /** Arcosmos's canonical types. */
      canonical_types: Schemas['CanonicalType'][]
      /** SIMBAD's types, in hierarchy order: each type is followed by its candidate type, then by the types below it, siblings by code (in byte order, so upper case first). `?` (unknown) comes first and `var` (variable) last, as SIMBAD leaves both out of its hierarchy. */
      simbad_types: Schemas['SimbadType'][]
    }
    metadata: Schemas['TypesMetadata']
  }
  /** One of Arcosmos's canonical object types. */
  CanonicalType: {
    /** The value `object_type` takes. */
    type: ('star' | 'brown_dwarf' | 'multiple_star' | 'planet' | 'star_cluster' | 'stellar_association' | 'nebula' | 'galaxy' | 'galaxy_group' | 'galaxy_cluster' | 'black_hole' | 'transient') | (string & {})
    /** What the type covers, and where Arcosmos takes it from. */
    description: string
    /** The codes of the SIMBAD types that map to it, in `simbad_types` order. */
    simbad_types: string[]
  }
  TypesMetadata: {
    api_version: 'v1'
    generated_at: string
    catalogs: Schemas['Catalog'][]
  }
  TypeResponse: {
    data: Schemas['SimbadTypeDetail']
    metadata: Schemas['TypeMetadata']
  }
  /** A SIMBAD object type, with its neighbours in SIMBAD's hierarchy named. */
  SimbadTypeDetail: {
    /** SIMBAD's code for the type. */
    otype: string
    /** SIMBAD's short name for the type. */
    label: string
    /** What the type is, in SIMBAD's words. */
    description: string
    /** SIMBAD's note on the type, such as what it includes. Null when it gives none. */
    comment: string | null
    /** Whether the type means "possibly X" rather than X (`WR?`, `Pl?`). Each candidate type stands for one confirmed type, `candidate_for`. */
    candidate: boolean
    /** For a candidate type, the code of the type it is a candidate for. Null for other types. */
    candidate_for: string | null
    /** The type's place in SIMBAD's hierarchy: the codes from the most general type down to this one, as SIMBAD publishes it (`* > Ma* > sg* > s*b > WR*`, split). A candidate type shares the path of the type it is a candidate for, so its last code is `candidate_for`. Empty for the two types SIMBAD leaves out of its hierarchy, `?` (unknown) and `var` (variable). */
    path: string[]
    /** The Arcosmos canonical type this SIMBAD type maps to, as `object_type` gives it; `GET /types` lists the canonical types and what maps to each. Null for candidate types and for types that say how an object was detected rather than what it is (radio, infrared or X-ray source, ...). An object whose main type is a candidate can still be typed, by what its confirmed types share with it (see `GET /types`). */
    canonical_type: ('star' | 'brown_dwarf' | 'multiple_star' | 'planet' | 'star_cluster' | 'stellar_association' | 'nebula' | 'galaxy' | 'galaxy_group' | 'galaxy_cluster' | 'black_hole' | 'transient') | null | (string & {})
    /** The types above it in SIMBAD's hierarchy, most general first: `path` without its last code, named. */
    ancestors: Schemas['SimbadTypeRef'][]
    /** The confirmed types directly below it in SIMBAD's hierarchy. Empty for a candidate type. */
    subtypes: Schemas['SimbadTypeRef'][]
    /** The candidate types for it (`WR?` for `WR*`). Empty for a candidate type. */
    candidate_types: Schemas['SimbadTypeRef'][]
  }
  /** A SIMBAD object type, named. `GET /types/{otype}` describes it in full. */
  SimbadTypeRef: {
    /** SIMBAD's code for the type. */
    otype: string
    /** SIMBAD's short name for the type. */
    label: string
    /** What the type is, in SIMBAD's words. */
    description: string
  }
  TypeMetadata: {
    api_version: 'v1'
    generated_at: string
    catalogs: Schemas['Catalog'][]
  }
  StarSearchResponse: {
    data: Schemas['Star'][]
    metadata: Schemas['StarSearchMetadata']
  }
  /** A star in the nearby-stars table. `distance_from_sun` is derived from the parallax (see Distance), and `photometry` holds Gaia magnitudes as published plus values derived from them. `source` is the catalog row every published value here was read from. */
  Star: {
    object: (Schemas['ObjectSummary'] & {
      /** `catalog_record`: identity sync linked this catalog record to the object. `shared_gaia_dr3`: SIMBAD lists the star's Gaia DR3 source for the object. */
      matched_by: ('catalog_record' | 'shared_gaia_dr3') | (string & {})
    }) | null
    designations: {
      cns5: number | null
      /** Gliese-Jahreiss number, from CNS5. */
      gj: string | null
      /** Component of a multiple system, from CNS5. */
      component: string | null
      hip: number | null
      /** Gaia DR3 source_id, as a string (it exceeds 2^53). */
      gaia_dr3: string | null
    }
    /** As published. Null for the Sun. */
    position: Schemas['StarPosition'] | null
    /** As published. Null for the Sun. */
    parallax: Schemas['Parallax'] | null
    distance_from_sun: Schemas['Distance']
    /** How many planets the NASA Exoplanet Archive lists for the star (so 0 for the Sun, whose planets come from the Solar System compilation). `/objects/{id}/planets` lists them, the Sun's too. */
    planet_count: number
    photometry: Schemas['StarPhotometry']
    source: Schemas['Source']
  }
  StarSearchMetadata: {
    api_version: 'v1'
    generated_at: string
    query: Schemas['StarQuery']
    page: Schemas['Page']
    catalogs: Schemas['Catalog'][]
  }
  /** The search as applied: every parameter, null when not given, defaults filled in. A bound is echoed as given and in the unit it is compared in, under that unit's name: `{ "value": 50, "unit": "ly", "pc": 15.33 }`, `{ "value": -1, "unit": "mag", "mag": -1 }`. */
  StarQuery: {
    distance_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'pc' | 'ly'
      /** The value in pc, the unit it is compared in. */
      pc: number
    } | null
    distance_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'pc' | 'ly'
      /** The value in pc, the unit it is compared in. */
      pc: number
    } | null
    g_mag_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'mag'
      /** The value in mag, the unit it is compared in. */
      mag: number
    } | null
    g_mag_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'mag'
      /** The value in mag, the unit it is compared in. */
      mag: number
    } | null
    absolute_g_mag_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'mag'
      /** The value in mag, the unit it is compared in. */
      mag: number
    } | null
    absolute_g_mag_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'mag'
      /** The value in mag, the unit it is compared in. */
      mag: number
    } | null
    bp_rp_min: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'mag'
      /** The value in mag, the unit it is compared in. */
      mag: number
    } | null
    bp_rp_max: {
      /** The value as given. */
      value: number
      /** The unit as given. */
      unit: 'mag'
      /** The value in mag, the unit it is compared in. */
      mag: number
    } | null
    parallax_over_error_min: number | null
    /** Whether only stars with known planets were returned. */
    has_planets: boolean
    sort: 'distance' | 'g_mag' | 'absolute_g_mag' | 'bp_rp'
    order: 'asc' | 'desc'
  }
  BrightStarsResponse: {
    data: Schemas['BrightStar'][]
    metadata: Schemas['BrightStarsMetadata']
  }
  /** A Hipparcos star. Its position, parallax, Hp and colors are as the catalog publishes them; `distance_from_sun` and `photometry.gaia_estimate` are derived, the distance from the best measurement any catalog gives, as for the star's object. */
  BrightStar: {
    /** The Arcosmos object with this HIP number, once identity sync has linked one. Request it from /objects by id. */
    object: Schemas['ObjectSummary'] | null
    /** The Hipparcos number. */
    hip: number
    /** The same star's row in the nearby-stars table (`GET /stars`), as that table's `source` names it, when it is within about 100 pc and listed there. Null otherwise: farther away, or too bright for the catalogs that table is built from. */
    nearby_star: {
      catalog: ('cns5' | 'gcns') | (string & {})
      /** The CNS5 number, or the Gaia source id. */
      record: string
    } | null
    position: Schemas['StarPosition'] & unknown
    parallax: Schemas['Parallax'] & unknown
    /** Derived: the star's distance from the Sun in parsecs, the one `GET /objects/{identifier}` gives its `object` in `derived`, with its method and the measurement it came from (see the Object schema's `derived`). So it comes from the literature compilation's distance or parallax where that gives one, else SIMBAD's parallax, else the most precise other one, Gaia DR4's included, and Hipparcos's own `parallax` above only where nothing comes before it. A star with no `object` takes `1000 / parallax` from its Hipparcos parallax. Each parallax must be at least 5 times its error: null where none is, and no distance is published. */
    distance_from_sun: Schemas['DerivedValue'] | null
    photometry: {
      hp_mag: Schemas['Magnitude'] & unknown
      /** The color B-V, as published. Null for the 1,143 stars the catalog has no color for (it writes zeros there). `uncertainty` is null where the catalog gives an error of zero. */
      b_v: Schemas['Magnitude'] | null
      /** The color V-I, as published; the catalog gives no error for it. For many red and variable stars Hipparcos derived it from other colors rather than measured it. */
      v_i: Schemas['Magnitude'] | null
      /** SIMBAD's Johnson V, as published: what `gaia_estimate.g_mag` is computed from where its `from` is `v`. Given so far only for a star whose Hp is saturated (brighter than Hp 0), and null for the rest, though more may have it later; null too where SIMBAD has no V. `source` names the SIMBAD object. */
      v_mag: (Schemas['Magnitude'] & {
        reference?: Schemas['Reference'] & unknown
        source: Schemas['Source']
      }) | null
      /** Null without a color a relation holds for. */
      gaia_estimate: Schemas['GaiaEstimate'] | null
    }
    source: Schemas['Source']
  }
  /** What Gaia would have measured, estimated from Hipparcos photometry: not Gaia measurements. The relations are Gaia EDR3's own fits between the two catalogues (Riello et al. 2021, A&A 649, A3, Table C.2, bibcode 2021A&A...649A...3R), each used only inside the color range it was fitted in (Table C.1). They describe ordinary stars and M giants; a heavily reddened or peculiar star can lie further off than the stated uncertainty. Use them to place a star beside Gaia photometry, as on a color-magnitude diagram, not as measurements. */
  GaiaEstimate: {
    /**
     * Derived: Gaia G, as `hp_mag` plus G - Hp from the color named in `from`. From B-V: `-0.02392 - 0.4069 (B-V) + 0.04569 (B-V)^2 - 0.0452 (B-V)^3`, scatter 0.02417 mag, for `-0.25 < B-V < 1.9`; its one sigma also carries the error of B-V through the slope, so it needs a published error. From V-I: `0.01546 - 0.4308 (V-I) - 0.01872 (V-I)^2`, scatter 0.08191 mag, for `-0.25 < V-I < 5`; V-I has no published error, so its one sigma is the scatter alone. Hp's error is added to either.
     *
     * A star brighter than Hp 0 (Sirius and Canopus) takes `v_mag` plus G - V from B-V instead, and `from` is `v`: Hipparcos's detector counted too few of such a star's photons, so Sirius's Hp is about 0.37 mag too faint (Bohlin 2014, bibcode 2014AJ....147..127B). G - V is `-0.04749 - 0.0124 (B-V) - 0.2901 (B-V)^2 + 0.02008 (B-V)^3`, scatter 0.04772 mag, for `-0.4 < B-V < 3.3`, and its one sigma also carries B-V's error through the slope and V's where SIMBAD gives one. Without a V, or a B-V with an error, such a star keeps the estimate from its Hp.
     */
    g_mag: Schemas['DerivedMagnitude'] & {
      /** What G was computed from: `hp_mag` and G - Hp from `b_v` or from `v_i`, whichever gives the smaller uncertainty, or `v`, `v_mag` and G - V from B-V, for a star whose Hp is saturated. */
      from: ('b_v' | 'v_i' | 'v') | (string & {})
    }
    /** Derived: Gaia BP - RP from V-I, `-0.01612 + 1.274 (V-I) - 0.08143 (V-I)^2`, for `-0.5 < V-I < 3.5`. Its one sigma is the fit's scatter, 0.082 mag. Null outside that range. */
    bp_rp: Schemas['DerivedMagnitude'] | null
    /** Derived: `g_mag - 5 log10(d / 10 pc)` at the star's `distance_from_sun`, with one sigma `sqrt(sigma_G^2 + (5 / ln(10) * sigma_d / d)^2)`. Its `parallax_uncertainty` is the distance's share, `5 / ln(10) * sigma_d / d`, which for a distance from a parallax is `5 / ln(10) * sigma_parallax / parallax`. Null where the star has no `distance_from_sun`. No extinction correction. */
    absolute_g_mag: Schemas['AbsoluteMagnitude'] | null
  }
  BrightStarsMetadata: {
    api_version: 'v1'
    generated_at: string
    query: {
      hp_mag_max: {
        /** The value as given. */
        value: number
        /** The unit as given. */
        unit: 'mag'
        /** The value in mag, the unit it is compared in. */
        mag: number
      } | null
    }
    page: Schemas['Page']
    catalogs: Schemas['Catalog'][]
  }
  NamesResponse: {
    data: Schemas['NameCompletion'][]
    metadata: Schemas['NamesMetadata']
  }
  /** A name that completes, or resembles, what was typed. */
  NameCompletion: {
    /** The name that matched what was typed. */
    name: string
    /** How: `prefix`, the name starts with the query (spaces and punctuation aside); `word`, one of its words does ("cent" in Proxima Centauri); `similar`, it looks like the query (a typo), offered only when no name starts with it and the query resolves to nothing; `resolved`, the whole query names this object as `GET /objects/{identifier}` would resolve it, though no name here completes it (a designation such as `HD 206936`), and `name` is the identifier it matched. */
    match: ('prefix' | 'word' | 'similar' | 'resolved') | (string & {})
    object: Schemas['ObjectSummary']
    /** What to request the object by, from `GET /objects/{identifier}` or any other route: `name` when it resolves to this object, else the object's id, for a name another object answers to first. */
    query: string
    /** How many publications SIMBAD lists for the object, by which names of the same kind are ordered. Null without a SIMBAD record. */
    citations: number | null
  }
  NamesMetadata: {
    api_version: 'v1'
    generated_at: string
    query: {
      q: string
      limit: number
    }
    catalogs: Schemas['Catalog'][]
  }
  MatchResponse: {
    /** One entry per position sent, in the same order. */
    data: Schemas['MatchEntry'][]
    metadata: Schemas['MatchMetadata']
  }
  /** What one position matched. */
  MatchEntry: Schemas['MatchedPosition'] | Schemas['UnmatchedPosition'] | Schemas['InvalidPosition']
  MatchedPosition: {
    query: Schemas['MatchQuery']
    status: 'matched'
    /** How many objects lie within the radius, `limit` or not. */
    total: number
    /** The nearest of them, nearest first. */
    matches: Schemas['PositionMatch'][]
  }
  /** The position as sent. */
  MatchQuery: {
    ra: number
    dec: number
    /** The epoch used: as sent, or 2000. */
    epoch: number
  }
  /** An object within the radius of a position. */
  PositionMatch: {
    object: Schemas['ObjectSummary']
    /** Derived: the great-circle angle from the position sent to the object, at the position's epoch: from `moved` when the object was moved, else from `position`. */
    separation: {
      value: number
      unit: 'arcsec'
    }
    position: Schemas['ConePosition']
    /** Where its space motion takes the object by the position's epoch. Null when the epochs agree, or the object has no proper motion. */
    moved: Schemas['MovedPosition'] | null
    source: Schemas['Source']
  }
  /** Derived: `position` moved to the epoch of the position matched by SIMBAD's proper motion, and its parallax and radial velocity where SIMBAD gives them: along a straight line in space, with the perspective and light-time effects, as Astropy's apply_space_motion and ERFA's pmsafe move a star. The separation is measured from here. */
  MovedPosition: {
    ra: number
    dec: number
    unit: 'deg'
    frame: 'ICRS'
    /** The epoch it was moved to: the position's. */
    epoch: number
    proper_motion: {
      /** mu_alpha* = mu_alpha cos(dec), as SIMBAD publishes it. */
      ra: number
      dec: number
      unit: 'mas/yr'
    }
    /** One sigma: the position's larger error and its proper motion's larger error times the years moved, added in quadrature. Null when SIMBAD lacks either error. */
    uncertainty: Schemas['MovedPositionUncertainty'] | null
  }
  /** A one-sigma error on the sky, in mas. */
  MovedPositionUncertainty: {
    kind: 'symmetric'
    value: number
    unit: 'mas'
  }
  /** No object lies within the radius. */
  UnmatchedPosition: {
    query: Schemas['MatchQuery']
    status: 'unmatched'
  }
  InvalidPosition: {
    query: Schemas['MatchQuery']
    status: 'invalid'
    message: string
  }
  MatchMetadata: {
    api_version: 'v1'
    generated_at: string
    query: {
      radius: {
        value: number
        unit: 'arcsec' | 'arcmin' | 'deg'
        /** The radius in degrees. */
        deg: number
      }
      limit: number
    }
    counts: {
      matched: number
      unmatched: number
      invalid: number
    }
    /** The catalogs the matched positions come from. */
    catalogs: Schemas['Catalog'][]
  }
  MatchRequest: {
    positions: Schemas['MatchPosition'][]
    /** How far from each position to look: a number and `arcsec`, `arcmin` or `deg`, at most 60 arcsec. */
    radius: string
    /** How many objects to give for each position, nearest first, at most 50. 5 when left out. `total` counts them all. */
    limit?: number
  }
  /** A position to match. */
  MatchPosition: {
    /** ICRS right ascension, decimal degrees from 0 up to 360. */
    ra: number
    /** ICRS declination, decimal degrees from -90 to 90. */
    dec: number
    /** The epoch of the position, as a Julian year (2016 for Gaia DR3). 2000 when left out. */
    epoch?: number
  }
  NewApiKeyResponse: {
    data: Schemas['NewApiKey']
    metadata: {
      api_version: 'v1'
      generated_at: string
    }
  }
  NewApiKey: {
    /** The key's id. It isn't secret: it names the key in paths. */
    id: string
    /** The label given when the key was created. */
    name: string | null
    /** The key's first characters, to tell keys apart. The full key is shown only when it is created. */
    prefix: string
    created_at: string
    /** When the key was revoked. A revoked key is refused on every route. */
    revoked_at: string | null
    /** For a key made when someone connected an app by signing in (OAuth, at `/mcp`), the app; null for a key created on the keys page. A connection has no secret anyone can send: its app sends short-lived access tokens, which stop working the moment the connection is revoked, and its `prefix` names no key. Connections don't count toward the plan's key limit. */
    connection: Schemas['KeyConnection'] | null
    /** The key. Send it as `Authorization: Bearer <key>`. It is shown only here: Arcosmos stores a hash of it, so a lost key can't be recovered, only replaced. */
    secret: string
  }
  /** An app connected to the account by signing in, as an MCP client does at `/mcp` instead of sending a key. */
  KeyConnection: {
    /** The app's OAuth client id. Most apps name themselves by the address of a document that describes them, so this is usually a URL on the app's own site. */
    client_id: string
  }
  /** The route acts for a signed-in person, and the request named none, or a session that has expired or signed out. Only Arcosmos's website, acting for someone signed in there, gets this far. */
  SignInRequiredError: {
    error: {
      code: 'sign_in_required'
      message: string
    }
  }
  ForbiddenError: {
    error: {
      code: 'forbidden'
      message: string
    }
  }
  /** The account already holds as many unrevoked keys as it may. Revoke one first. */
  KeyLimitReachedError: {
    error: {
      code: 'key_limit_reached'
      message: string
    }
  }
  NewApiKeyRequest: {
    /** A label to tell your keys apart. */
    name?: string
  }
  ApiKeysResponse: {
    data: Schemas['ApiKey'][]
    metadata: {
      api_version: 'v1'
      generated_at: string
      /** The account the keys belong to. */
      account: {
        id: string
        name: string
      }
      /** How many of the account's keys are not revoked, connections left out: the keys the plan's limit counts. */
      active_keys: number
      /** How many unrevoked keys the account may hold at once. Revoke one to create another. */
      max_active_keys: number
      page: Schemas['Page']
    }
  }
  ApiKey: {
    /** The key's id. It isn't secret: it names the key in paths. */
    id: string
    /** The label given when the key was created. */
    name: string | null
    /** The key's first characters, to tell keys apart. The full key is shown only when it is created. */
    prefix: string
    created_at: string
    /** When the key was revoked. A revoked key is refused on every route. */
    revoked_at: string | null
    /** For a key made when someone connected an app by signing in (OAuth, at `/mcp`), the app; null for a key created on the keys page. A connection has no secret anyone can send: its app sends short-lived access tokens, which stop working the moment the connection is revoked, and its `prefix` names no key. Connections don't count toward the plan's key limit. */
    connection: Schemas['KeyConnection'] | null
  }
  ApiKeyResponse: {
    data: Schemas['ApiKeyWithUsage']
    metadata: {
      api_version: 'v1'
      generated_at: string
    }
  }
  ApiKeyWithUsage: {
    /** The key's id. It isn't secret: it names the key in paths. */
    id: string
    /** The label given when the key was created. */
    name: string | null
    /** The key's first characters, to tell keys apart. The full key is shown only when it is created. */
    prefix: string
    created_at: string
    /** When the key was revoked. A revoked key is refused on every route. */
    revoked_at: string | null
    /** For a key made when someone connected an app by signing in (OAuth, at `/mcp`), the app; null for a key created on the keys page. A connection has no secret anyone can send: its app sends short-lived access tokens, which stop working the moment the connection is revoked, and its `prefix` names no key. Connections don't count toward the plan's key limit. */
    connection: Schemas['KeyConnection'] | null
    usage: Schemas['ApiKeyUsage']
  }
  ApiKeyUsage: {
    /** Requests made with the key, whatever their status. Requests to `/api-keys` routes aren't counted. */
    requests: number
    first_request_at: string | null
    last_request_at: string | null
    /** Requests per route, most used first. */
    routes: Schemas['RouteUsage'][]
  }
  RouteUsage: {
    method: string
    /** The route, as the reference documents it. */
    route: string
    requests: number
    last_request_at: string
  }
  RevokedApiKeyResponse: {
    data: Schemas['ApiKey']
    metadata: {
      api_version: 'v1'
      generated_at: string
    }
  }
  AccountResponse: {
    data: Schemas['Account']
    metadata: {
      api_version: 'v1'
      generated_at: string
    }
  }
  Account: {
    id: string
    name: string
    created_at: string
    /** The signed-in person's role in the account; null when the request is made with one of its keys. */
    role: ('owner' | 'member') | null | (string & {})
    plan: Schemas['Plan']
    quota: Schemas['Quota']
    keys: {
      /** Keys that aren't revoked, connections left out. */
      active: number
      /** How many unrevoked keys the account may hold at once. */
      max_active: number
    }
    usage: Schemas['AccountUsage']
  }
  Plan: {
    id: string
    name: string
    /** Requests the account's keys may make a month, together. */
    monthly_requests: number
    /** How many unrevoked keys the account may hold at once. */
    max_active_keys: number
    /** The burst limit the account's keys share: about `requests` every `seconds`. */
    rate_limit: {
      requests: number
      seconds: number
    }
  }
  Quota: {
    /** The month's first day, in UTC. */
    period_start: string
    /** When the next month starts, in UTC. */
    resets_at: string
    /** The plan's monthly requests. */
    limit: number
    /** Requests counted this month. It can pass `limit` by what was in flight. */
    used: number
    /** Requests left this month, never below 0. */
    remaining: number
  }
  AccountUsage: {
    /** The start of the period: midnight UTC, `days` - 1 days before today. */
    from: string
    /** The end of the period: when the response was made. */
    to: string
    /** How many days, today included, the period covers. */
    days: number
    /** Requests made with the account's keys in the period, whatever their status. */
    requests: number
    by_status: {
      /** Answered with a 2xx or 3xx status. */
      success: number
      /** Answered with a 4xx status, such as a 400, 404 or 429. */
      client_error: number
      /** Answered with a 5xx status. */
      server_error: number
    }
    /** Every day of the period, oldest first, including days with none. */
    by_day: Schemas['DayUsage'][]
    /** Requests per route, most used first. */
    by_route: Schemas['AccountRouteUsage'][]
    /** Requests per key, most used first: every unrevoked key, and every revoked key used in the period. */
    by_key: Schemas['AccountKeyUsage'][]
  }
  DayUsage: {
    /** A day in UTC. */
    date: string
    requests: number
  }
  AccountRouteUsage: {
    method: string
    /** The route, as the reference documents it. */
    route: string
    requests: number
  }
  AccountKeyUsage: {
    id: string
    name: string | null
    prefix: string
    revoked_at: string | null
    /** For a key made when someone connected an app by signing in (OAuth, at `/mcp`), the app; null for a key created on the keys page. A connection has no secret anyone can send: its app sends short-lived access tokens, which stop working the moment the connection is revoked, and its `prefix` names no key. Connections don't count toward the plan's key limit. */
    connection: Schemas['KeyConnection'] | null
    requests: number
    /** The key's last request in the period. */
    last_request_at: string | null
  }
}

/** Every operation of the API by its operationId: what it takes and what it gives. */
export interface Operations {
  /**
   * Look up an object
   *
   * `GET /objects/{identifier}`
   */
  getObject: {
    path: { identifier: string }
    query: Record<string, never>
    body: never
    response: Schemas['ObjectResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List the planets an object hosts
   *
   * `GET /objects/{identifier}/planets`
   */
  listPlanets: {
    path: { identifier: string }
    query: Record<string, never>
    body: never
    response: Schemas['PlanetsResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List stars near an object
   *
   * `GET /objects/{identifier}/nearby`
   */
  listNearbyStars: {
    path: { identifier: string }
    query: {
      /** How far to search: a number and a unit, `pc` or `ly`. At most 100 pc. */
      radius: `${number} pc` | `${number} ly` | Quantity<'length'>
      /** With `true`, only stars the NASA Exoplanet Archive lists planets for. Leave it out for every star. */
      has_planets?: true
      /** Stars per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['NearbyResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['OutsideCoverageError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List stars near a point in space
   *
   * `GET /sky/nearby`
   */
  listStarsNearPoint: {
    path: Record<string, never>
    query: {
      /** Right ascension, ICRS, in decimal degrees: 0 up to 360. */
      ra: number
      /** Declination, ICRS, in decimal degrees: -90 to 90. */
      dec: number
      /** The point's distance from the Sun: a number and a unit, `pc` or `ly`. At most 1000 pc. */
      distance: `${number} pc` | `${number} ly` | Quantity<'length'>
      /** How far to search: a number and a unit, `pc` or `ly`. At most 100 pc. */
      radius: `${number} pc` | `${number} ly` | Quantity<'length'>
      /** With `true`, only stars the NASA Exoplanet Archive lists planets for. Leave it out for every star. */
      has_planets?: true
      /** Stars per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['PointNearbyResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * The distance between two stars
   *
   * `GET /objects/{identifier}/distance/{other}`
   */
  getDistance: {
    path: { identifier: string; other: string }
    query: Record<string, never>
    body: never
    response: Schemas['DistanceBetweenResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['OutsideCoverageError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Resolve many identifiers
   *
   * `POST /objects/resolve`
   */
  resolveIdentifiers: {
    path: Record<string, never>
    query: Record<string, never>
    body: Schemas['ResolveRequest']
    response: Schemas['ResolveResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnsupportedMediaTypeError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List the objects an object contains
   *
   * `GET /objects/{identifier}/members`
   */
  listMembers: {
    path: { identifier: string }
    query: {
      /** Links per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['HierarchyResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List the objects an object belongs to
   *
   * `GET /objects/{identifier}/parents`
   */
  listParents: {
    path: { identifier: string }
    query: {
      /** Links per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['HierarchyResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List every published parameter set
   *
   * `GET /objects/{identifier}/solutions`
   */
  listSolutions: {
    path: { identifier: string }
    query: Record<string, never>
    body: never
    response: Schemas['SolutionsResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * An object's star system
   *
   * `GET /objects/{identifier}/system`
   */
  getSystem: {
    path: { identifier: string }
    query: Record<string, never>
    body: never
    response: Schemas['SystemResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['NotASystemError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List objects within an angle of a position
   *
   * `GET /sky/cone`
   */
  searchCone: {
    path: Record<string, never>
    query: {
      /** Right ascension, ICRS, in decimal degrees: 0 up to 360. */
      ra: number
      /** Declination, ICRS, in decimal degrees: -90 to 90. */
      dec: number
      /** The cone's radius: a number and `arcsec`, `arcmin` or `deg`. At most 1 deg. */
      radius: `${number} arcsec` | `${number} arcmin` | `${number} deg` | Quantity<'angle'>
      /** Objects per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['SkyConeResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List objects within an angle of an object
   *
   * `GET /objects/{identifier}/cone`
   */
  listObjectsAround: {
    path: { identifier: string }
    query: {
      /** The cone's radius: a number and `arcsec`, `arcmin` or `deg`. At most 1 deg. */
      radius: `${number} arcsec` | `${number} arcmin` | `${number} deg` | Quantity<'angle'>
      /** Objects per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['ObjectConeResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['NoPositionError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List the hosted catalogs
   *
   * `GET /catalogs`
   */
  listCatalogs: {
    path: Record<string, never>
    query: Record<string, never>
    body: never
    response: Schemas['CatalogsResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Look up a catalog
   *
   * `GET /catalogs/{id}`
   */
  getCatalog: {
    path: { id: string }
    query: Record<string, never>
    body: never
    response: Schemas['CatalogResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['NotFoundError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Look up a catalog record
   *
   * `GET /catalogs/{id}/records/{key}`
   */
  getCatalogRecord: {
    path: { id: string; key: string }
    query: Record<string, never>
    body: never
    response: Schemas['CatalogRowResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['NotFoundError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Search a catalog's rows by position
   *
   * `GET /catalogs/{id}/cone`
   */
  catalogCone: {
    path: { id: string }
    query: {
      /** Right ascension of the center, ICRS decimal degrees. */
      ra: number
      /** Declination of the center, ICRS decimal degrees. */
      dec: number
      /** The cone's radius: a number and `arcsec`, `arcmin` or `deg`, at most 1 deg. */
      radius: `${number} arcsec` | `${number} arcmin` | `${number} deg` | Quantity<'angle'>
      /** Lower bound on G (`phot_g_mean_mag`): leaves out the sources brighter than it. Written as a number, which may be negative, and the unit `mag`. */
      g_mag_min?: `${number} mag` | Quantity<'magnitude'>
      /** Upper bound on G: leaves out the sources fainter than it. Written as a number, which may be negative, and the unit `mag`. */
      g_mag_max?: `${number} mag` | Quantity<'magnitude'>
      /** Lower bound on `parallax`: `1 mas` keeps the sources nearer than about 1 kpc. A parallax is noisy, and can be negative; pair it with `parallax_over_error_min`. Written as a number and a unit: `mas` or `arcsec`. */
      parallax_min?: `${number} mas` | `${number} arcsec` | Quantity<'angle'>
      /** Upper bound on `parallax`. Written as a number and a unit: `mas` or `arcsec`. */
      parallax_max?: `${number} mas` | `${number} arcsec` | Quantity<'angle'>
      /** Only sources whose parallax is at least this many times its error (`parallax / parallax_error`), a plain number. `5` keeps parallaxes known to 20%. */
      parallax_over_error_min?: number
      /** The most rows a page holds, at most 1000. 100 when left out. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['CatalogConeResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['NotFoundError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Search exoplanets
   *
   * `GET /exoplanets`
   */
  searchExoplanets: {
    path: Record<string, never>
    query: {
      /** Nearest system distance from the Sun (`sy_dist`). A number and a unit: `pc` or `ly`. */
      distance_min?: `${number} pc` | `${number} ly` | Quantity<'length'>
      /** Farthest system distance from the Sun (`sy_dist`). A number and a unit: `pc` or `ly`. */
      distance_max?: `${number} pc` | `${number} ly` | Quantity<'length'>
      /** Nearest derived distance of the host from the Sun (`host_distance`, see Two distances above). A number and a unit: `pc` or `ly`. */
      host_distance_min?: `${number} pc` | `${number} ly` | Quantity<'length'>
      /** Farthest derived distance of the host from the Sun (`host_distance`, see Two distances above). A number and a unit: `pc` or `ly`. */
      host_distance_max?: `${number} pc` | `${number} ly` | Quantity<'length'>
      /** Smallest planet radius (`pl_rade`). A number and a unit: `R_earth` or `R_jup`. */
      radius_min?: `${number} R_earth` | `${number} R_jup` | Quantity<'length'>
      /** Largest planet radius (`pl_rade`). A number and a unit: `R_earth` or `R_jup`. */
      radius_max?: `${number} R_earth` | `${number} R_jup` | Quantity<'length'>
      /** Smallest planet mass (`pl_bmasse`, see Mass above). A number and a unit: `M_earth` or `M_jup`. */
      mass_min?: `${number} M_earth` | `${number} M_jup` | Quantity<'mass'>
      /** Largest planet mass (`pl_bmasse`, see Mass above). A number and a unit: `M_earth` or `M_jup`. */
      mass_max?: `${number} M_earth` | `${number} M_jup` | Quantity<'mass'>
      /** Only planets whose mass is of these kinds, comma-separated: `mass` a true mass (the archive's `Mass`, or `Msin(i)/sin(i)`: M sin i divided by a separately measured sin i), `msini` a minimum mass M sin i, `mass_radius_relation` a mass the archive calculated from the radius. Planets with no mass are left out. */
      mass_basis?: readonly ('mass_radius_relation' | 'msini' | 'mass')[]
      /** Shortest orbital period (`pl_orbper`). A number and a unit: `d`, `h` or `yr`. `yr` is a Julian year, 365.25 days. */
      orbital_period_min?: `${number} d` | `${number} h` | `${number} yr` | Quantity<'time'>
      /** Longest orbital period (`pl_orbper`). A number and a unit: `d`, `h` or `yr`. `yr` is a Julian year, 365.25 days. */
      orbital_period_max?: `${number} d` | `${number} h` | `${number} yr` | Quantity<'time'>
      /** Lowest equilibrium temperature (`pl_eqt`). A number and a unit: `K`. */
      equilibrium_temperature_min?: `${number} K` | Quantity<'temperature'>
      /** Highest equilibrium temperature (`pl_eqt`). A number and a unit: `K`. */
      equilibrium_temperature_max?: `${number} K` | Quantity<'temperature'>
      /** Least insolation (`pl_insol`), relative to what Earth receives. A number and a unit: `S_earth`. */
      insolation_flux_min?: `${number} S_earth` | Quantity<'energy flux'>
      /** Most insolation (`pl_insol`), relative to what Earth receives. A number and a unit: `S_earth`. */
      insolation_flux_max?: `${number} S_earth` | Quantity<'energy flux'>
      /** Only planets discovered by one of these methods, comma-separated (`discoverymethod`, in lower case with underscores): `transit`, `radial_velocity`, `microlensing`, `imaging`, `transit_timing_variations`, `eclipse_timing_variations`, `orbital_brightness_modulation`, `pulsar_timing`, `astrometry`, `pulsation_timing_variations`, `disk_kinematics`. */
      discovery_method?: readonly ('orbital_brightness_modulation' | 'pulsation_timing_variations' | 'transit_timing_variations' | 'eclipse_timing_variations' | 'radial_velocity' | 'disk_kinematics' | 'pulsar_timing' | 'microlensing' | 'astrometry' | 'transit' | 'imaging')[]
      /** Earliest discovery year (`disc_year`). */
      discovery_year_min?: number
      /** Latest discovery year (`disc_year`). */
      discovery_year_max?: number
      /** With `exclude`, a value the archive calculated itself (see Calculated values above) never satisfies a range bound, as if the archive had none. It changes which planets match, not what each result contains. */
      calculated?: 'include' | 'exclude'
      /** The order: `distance` (`system_distance`), `host_distance` (the host's derived distance), `name` (the archive's name, by character code), or one of the quantities above, by its published value. Ties are broken by name. */
      sort?: 'distance' | 'name' | 'radius' | 'mass' | 'orbital_period' | 'equilibrium_temperature' | 'insolation_flux' | 'discovery_year' | 'host_distance'
      /** `asc` smallest first, `desc` largest first. Planets without a value still come last. */
      order?: 'asc' | 'desc'
      /** Planets per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Repeat the same filters and order with it. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['ExoplanetSearchResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Every exoplanet, as Apache Arrow
   *
   * `GET /exoplanets/all`
   */
  allExoplanets: {
    path: Record<string, never>
    query: Record<string, never>
    body: never
    response: Response
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Search Gaia DR4 exoplanet candidates
   *
   * `GET /exoplanets/candidates`
   */
  searchExoplanetCandidates: {
    path: Record<string, never>
    query: {
      /** Only candidates found by one of these methods, comma-separated: `astrometry` (Gaia-ASOI), `transit` (Gaia-TROI), `radial_velocity` (Gaia-RVOI). */
      method?: readonly ('radial_velocity' | 'astrometry' | 'transit')[]
      /** With `exclude`, candidates ESA's comments flag (see `flags`: false positives, and those it wants reviewed) are left out. */
      flagged?: 'include' | 'exclude'
      /** `only` the candidates since confirmed (`confirmed_as`, such as Gaia-4), `exclude` the others. */
      confirmed?: 'include' | 'exclude' | 'only'
      /** Farthest host distance (see Distance above). A number and a unit: `pc` or `ly`. */
      distance_max?: `${number} pc` | `${number} ly` | Quantity<'length'>
      /** The order: `id`, ESA's candidate id by character code (by method, then number), or `distance`. Ties are broken by id. */
      sort?: 'id' | 'distance'
      /** `asc` smallest first, `desc` largest first. Candidates without a distance still come last. */
      order?: 'asc' | 'desc'
      /** Candidates per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Repeat the same filters and order with it. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['ExoplanetCandidateSearchResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Look up a Gaia DR4 exoplanet candidate
   *
   * `GET /exoplanets/candidates/{id}`
   */
  getExoplanetCandidate: {
    path: { id: string }
    query: Record<string, never>
    body: never
    response: Schemas['ExoplanetCandidateResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['NotFoundError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List the Gaia DR4 exoplanet candidates an object hosts
   *
   * `GET /objects/{identifier}/exoplanet-candidates`
   */
  listObjectExoplanetCandidates: {
    path: { identifier: string }
    query: Record<string, never>
    body: never
    response: Schemas['ObjectExoplanetCandidatesResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List every type SIMBAD assigns an object
   *
   * `GET /objects/{identifier}/classifications`
   */
  listClassifications: {
    path: { identifier: string }
    query: Record<string, never>
    body: never
    response: Schemas['ClassificationsResponse']
    error: Schemas['AmbiguousIdentifierError'] | Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnknownIdentifierError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List the object types
   *
   * `GET /types`
   */
  listTypes: {
    path: Record<string, never>
    query: Record<string, never>
    body: never
    response: Schemas['TypesResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Look up a SIMBAD object type
   *
   * `GET /types/{otype}`
   */
  getType: {
    path: { otype: string }
    query: Record<string, never>
    body: never
    response: Schemas['TypeResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['NotFoundError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Search nearby stars
   *
   * `GET /stars`
   */
  searchStars: {
    path: Record<string, never>
    query: {
      /** Nearest distance from the Sun, `1000 / parallax`. Written as a number and a unit: `pc` or `ly`. */
      distance_min?: `${number} pc` | `${number} ly` | Quantity<'length'>
      /** Farthest distance from the Sun, `1000 / parallax`. Written as a number and a unit: `pc` or `ly`. */
      distance_max?: `${number} pc` | `${number} ly` | Quantity<'length'>
      /** Lower bound on apparent Gaia G (`photometry.g_mag`): leaves out the stars brighter than it. Written as a number, which may be negative, and the unit `mag`. */
      g_mag_min?: `${number} mag` | Quantity<'magnitude'>
      /** Upper bound on apparent Gaia G: leaves out the stars fainter than it, so `6 mag` keeps the stars at least as bright as G = 6. Written as a number, which may be negative, and the unit `mag`. */
      g_mag_max?: `${number} mag` | Quantity<'magnitude'>
      /** Lower bound on the derived absolute G magnitude (`photometry.absolute_g_mag`): leaves out the stars more luminous than it. Written as a number, which may be negative, and the unit `mag`. */
      absolute_g_mag_min?: `${number} mag` | Quantity<'magnitude'>
      /** Upper bound on the derived absolute G magnitude: leaves out the stars less luminous than it. The Sun's is about 4.7. Written as a number, which may be negative, and the unit `mag`. */
      absolute_g_mag_max?: `${number} mag` | Quantity<'magnitude'>
      /** Lower bound on the derived color BP - RP (`photometry.bp_rp`): leaves out the stars bluer than it. Written as a number, which may be negative, and the unit `mag`. */
      bp_rp_min?: `${number} mag` | Quantity<'magnitude'>
      /** Upper bound on the derived color BP - RP: leaves out the stars redder than it. The Sun's is about 0.82. Written as a number, which may be negative, and the unit `mag`. */
      bp_rp_max?: `${number} mag` | Quantity<'magnitude'>
      /** Only stars whose parallax is at least this many times its error (`parallax / sigma_parallax`), a plain number. `10` keeps parallaxes known to 10%, for which `1000 / parallax` is close to unbiased and the parallax adds at most about 0.22 mag to the absolute magnitude's uncertainty. The Sun, with no parallax but an exact distance, always passes. Left out, no star is excluded for its parallax. */
      parallax_over_error_min?: number
      /** With `true`, only stars the NASA Exoplanet Archive lists planets for. Leave it out for every star. */
      has_planets?: true
      /** The order: `distance` from the Sun, `g_mag` (apparent G), `absolute_g_mag`, or `bp_rp`. Ties are broken by catalog and row. */
      sort?: 'distance' | 'g_mag' | 'absolute_g_mag' | 'bp_rp'
      /** `asc` smallest value first: nearest, brightest or bluest. `desc` largest first. Stars without the value still come last. */
      order?: 'asc' | 'desc'
      /** Stars per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Repeat the same filters, sort and order with it. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['StarSearchResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Every nearby star, as Apache Arrow
   *
   * `GET /stars/all`
   */
  allStars: {
    path: Record<string, never>
    query: Record<string, never>
    body: never
    response: Response
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List the brightest stars
   *
   * `GET /stars/bright`
   */
  listBrightStars: {
    path: Record<string, never>
    query: {
      /** Upper bound on the Hipparcos magnitude Hp: leaves out the stars fainter than it. A number, which may be negative, and the unit `mag`. Left out, every Hipparcos star is listed. */
      hp_mag_max?: `${number} mag` | Quantity<'magnitude'>
      /** Stars per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Repeat the same `hp_mag_max` with it. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['BrightStarsResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Complete a name as it is typed
   *
   * `GET /names`
   */
  completeNames: {
    path: Record<string, never>
    query: {
      /** What has been typed so far. */
      q: string
      /** How many names to give, at most 20. 8 when left out. */
      limit?: number
    }
    body: never
    response: Schemas['NamesResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Cross-match positions
   *
   * `POST /sky/match`
   */
  matchPositions: {
    path: Record<string, never>
    query: Record<string, never>
    body: Schemas['MatchRequest']
    response: Schemas['MatchResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['UnsupportedMediaTypeError'] | Schemas['RateLimitedError'] | Schemas['QuotaExceededError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Create an API key
   *
   * `POST /api-keys`
   */
  createApiKey: {
    path: Record<string, never>
    query: Record<string, never>
    body: Schemas['NewApiKeyRequest']
    response: Schemas['NewApiKeyResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['SignInRequiredError'] | Schemas['ForbiddenError'] | Schemas['KeyLimitReachedError'] | Schemas['UnsupportedMediaTypeError'] | Schemas['RateLimitedError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * List an account's API keys
   *
   * `GET /api-keys`
   */
  listApiKeys: {
    path: Record<string, never>
    query: {
      /** Keys per page. */
      limit?: number
      /** The previous page's `metadata.page.next_cursor`, to get the next page. Leave it out for the first page. */
      cursor?: string
    }
    body: never
    response: Schemas['ApiKeysResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['SignInRequiredError'] | Schemas['ForbiddenError'] | Schemas['RateLimitedError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Look up an API key and its usage
   *
   * `GET /api-keys/{id}`
   */
  getApiKey: {
    path: { id: string }
    query: Record<string, never>
    body: never
    response: Schemas['ApiKeyResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['SignInRequiredError'] | Schemas['ForbiddenError'] | Schemas['RateLimitedError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Revoke an API key
   *
   * `DELETE /api-keys/{id}`
   */
  revokeApiKey: {
    path: { id: string }
    query: Record<string, never>
    body: never
    response: Schemas['RevokedApiKeyResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['SignInRequiredError'] | Schemas['ForbiddenError'] | Schemas['RateLimitedError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
  /**
   * Get the account, its quota and its usage
   *
   * `GET /account`
   */
  getAccount: {
    path: Record<string, never>
    query: Record<string, never>
    body: never
    response: Schemas['AccountResponse']
    error: Schemas['InvalidRequestError'] | Schemas['ApiKeyRequiredError'] | Schemas['InvalidApiKeyError'] | Schemas['SignInRequiredError'] | Schemas['RateLimitedError'] | Schemas['InternalError'] | Schemas['UnavailableError']
  }
}

/** Every error code the API answers with, and the `details` each carries (undefined when none). */
export interface ErrorDetails {
  ambiguous_identifier: {
    candidates: Schemas['Candidate'][]
  }
  invalid_request: {
    /** The part of the request that failed: param, query, json or header. */
    target: string
    issues: {
      path: string
      message: string
    }[]
  }
  api_key_required: undefined
  invalid_api_key: undefined
  not_found: {
    /** Objects whose names look like the identifier ("Betelguese" suggests Betelgeuse), most alike first, up to 5. Only names are compared, not designations; empty when none is close. */
    suggestions: Schemas['Suggestion'][]
  } | undefined
  rate_limited: undefined
  quota_exceeded: {
    /** The account's plan. */
    plan: string
    /** Requests the plan allows a month. */
    limit: number
    /** Requests counted this month. */
    used: number
    /** When the next month starts, in UTC. */
    resets_at: string
  }
  internal_error: undefined
  unavailable: undefined
  outside_coverage: undefined
  unsupported_media_type: undefined
  not_a_system: undefined
  no_position: undefined
  sign_in_required: undefined
  forbidden: undefined
  key_limit_reached: undefined
}

/** How the client sends each operation: its method and path, the units each quantity parameter accepts, and how it answers. */
export const OPERATIONS = {
  getObject: { method: 'GET', path: '/objects/{identifier}', query: {}, response: 'json', paged: false },
  listPlanets: { method: 'GET', path: '/objects/{identifier}/planets', query: {}, response: 'json', paged: false },
  listNearbyStars: { method: 'GET', path: '/objects/{identifier}/nearby', query: { radius: { units: ['pc', 'ly'] }, has_planets: {}, limit: {}, cursor: {} }, response: 'json', paged: true },
  listStarsNearPoint: { method: 'GET', path: '/sky/nearby', query: { ra: {}, dec: {}, distance: { units: ['pc', 'ly'] }, radius: { units: ['pc', 'ly'] }, has_planets: {}, limit: {}, cursor: {} }, response: 'json', paged: true },
  getDistance: { method: 'GET', path: '/objects/{identifier}/distance/{other}', query: {}, response: 'json', paged: false },
  resolveIdentifiers: { method: 'POST', path: '/objects/resolve', query: {}, response: 'json', paged: false },
  listMembers: { method: 'GET', path: '/objects/{identifier}/members', query: { limit: {}, cursor: {} }, response: 'json', paged: true },
  listParents: { method: 'GET', path: '/objects/{identifier}/parents', query: { limit: {}, cursor: {} }, response: 'json', paged: true },
  listSolutions: { method: 'GET', path: '/objects/{identifier}/solutions', query: {}, response: 'json', paged: false },
  getSystem: { method: 'GET', path: '/objects/{identifier}/system', query: {}, response: 'json', paged: false },
  searchCone: { method: 'GET', path: '/sky/cone', query: { ra: {}, dec: {}, radius: { units: ['arcsec', 'arcmin', 'deg'] }, limit: {}, cursor: {} }, response: 'json', paged: true },
  listObjectsAround: { method: 'GET', path: '/objects/{identifier}/cone', query: { radius: { units: ['arcsec', 'arcmin', 'deg'] }, limit: {}, cursor: {} }, response: 'json', paged: true },
  listCatalogs: { method: 'GET', path: '/catalogs', query: {}, response: 'json', paged: false },
  getCatalog: { method: 'GET', path: '/catalogs/{id}', query: {}, response: 'json', paged: false },
  getCatalogRecord: { method: 'GET', path: '/catalogs/{id}/records/{key}', query: {}, response: 'json', paged: false },
  catalogCone: { method: 'GET', path: '/catalogs/{id}/cone', query: { ra: {}, dec: {}, radius: { units: ['arcsec', 'arcmin', 'deg'] }, g_mag_min: { units: ['mag'] }, g_mag_max: { units: ['mag'] }, parallax_min: { units: ['mas', 'arcsec'] }, parallax_max: { units: ['mas', 'arcsec'] }, parallax_over_error_min: {}, limit: {}, cursor: {} }, response: 'json', paged: true },
  searchExoplanets: { method: 'GET', path: '/exoplanets', query: { distance_min: { units: ['pc', 'ly'] }, distance_max: { units: ['pc', 'ly'] }, host_distance_min: { units: ['pc', 'ly'] }, host_distance_max: { units: ['pc', 'ly'] }, radius_min: { units: ['R_earth', 'R_jup'] }, radius_max: { units: ['R_earth', 'R_jup'] }, mass_min: { units: ['M_earth', 'M_jup'] }, mass_max: { units: ['M_earth', 'M_jup'] }, mass_basis: {}, orbital_period_min: { units: ['d', 'h', 'yr'] }, orbital_period_max: { units: ['d', 'h', 'yr'] }, equilibrium_temperature_min: { units: ['K'] }, equilibrium_temperature_max: { units: ['K'] }, insolation_flux_min: { units: ['S_earth'] }, insolation_flux_max: { units: ['S_earth'] }, discovery_method: {}, discovery_year_min: {}, discovery_year_max: {}, calculated: {}, sort: {}, order: {}, limit: {}, cursor: {} }, response: 'json', paged: true },
  allExoplanets: { method: 'GET', path: '/exoplanets/all', query: {}, response: 'arrow', paged: false },
  searchExoplanetCandidates: { method: 'GET', path: '/exoplanets/candidates', query: { method: {}, flagged: {}, confirmed: {}, distance_max: { units: ['pc', 'ly'] }, sort: {}, order: {}, limit: {}, cursor: {} }, response: 'json', paged: true },
  getExoplanetCandidate: { method: 'GET', path: '/exoplanets/candidates/{id}', query: {}, response: 'json', paged: false },
  listObjectExoplanetCandidates: { method: 'GET', path: '/objects/{identifier}/exoplanet-candidates', query: {}, response: 'json', paged: false },
  listClassifications: { method: 'GET', path: '/objects/{identifier}/classifications', query: {}, response: 'json', paged: false },
  listTypes: { method: 'GET', path: '/types', query: {}, response: 'json', paged: false },
  getType: { method: 'GET', path: '/types/{otype}', query: {}, response: 'json', paged: false },
  searchStars: { method: 'GET', path: '/stars', query: { distance_min: { units: ['pc', 'ly'] }, distance_max: { units: ['pc', 'ly'] }, g_mag_min: { units: ['mag'] }, g_mag_max: { units: ['mag'] }, absolute_g_mag_min: { units: ['mag'] }, absolute_g_mag_max: { units: ['mag'] }, bp_rp_min: { units: ['mag'] }, bp_rp_max: { units: ['mag'] }, parallax_over_error_min: {}, has_planets: {}, sort: {}, order: {}, limit: {}, cursor: {} }, response: 'json', paged: true },
  allStars: { method: 'GET', path: '/stars/all', query: {}, response: 'arrow', paged: false },
  listBrightStars: { method: 'GET', path: '/stars/bright', query: { hp_mag_max: { units: ['mag'] }, limit: {}, cursor: {} }, response: 'json', paged: true },
  completeNames: { method: 'GET', path: '/names', query: { q: {}, limit: {} }, response: 'json', paged: false },
  matchPositions: { method: 'POST', path: '/sky/match', query: {}, response: 'json', paged: false },
  createApiKey: { method: 'POST', path: '/api-keys', query: {}, response: 'json', paged: false },
  listApiKeys: { method: 'GET', path: '/api-keys', query: { limit: {}, cursor: {} }, response: 'json', paged: true },
  getApiKey: { method: 'GET', path: '/api-keys/{id}', query: {}, response: 'json', paged: false },
  revokeApiKey: { method: 'DELETE', path: '/api-keys/{id}', query: {}, response: 'json', paged: false },
  getAccount: { method: 'GET', path: '/account', query: {}, response: 'json', paged: false },
} as const
