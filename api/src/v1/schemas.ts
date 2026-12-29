// The shapes /api/v1 accepts and returns, as Zod schemas. They are the one definition of
// each shape: the TypeScript types are inferred from them, the OpenAPI document (and the
// Scalar reference at /api/v1/docs) is generated from them, and RPC clients get their
// types from the routes that use them.
//
// Responses are not validated at runtime. The compiler checks every handler's return
// value against its route's response schema instead.
import { z } from '@hono/zod-openapi'
import { openEnum } from './open-enums.ts'

/**
 * A named schema, or null. Use it instead of `.nullable()` on a schema registered with
 * `.openapi('Name')`: zod-to-openapi gives the nullable wrapper the schema's name, and the
 * shared component would then allow null wherever it is used.
 */
export function orNull<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.null()])
}

// --- Shared ---------------------------------------------------------------------------

export const SourceSchema = z.object({
  catalog: z.string().openapi({
    description: 'The catalog the value comes from. `metadata.catalogs` describes it.',
    example: 'simbad',
  }),
  release: z.string().nullable().openapi({
    description: 'The catalog release the value was read from.',
    example: '2026-10-14',
  }),
  record: z.string().optional().openapi({
    description: "The record's key in the catalog: a SIMBAD oid, a planet or host name, a source id, a JMDC star name, a HIP number.",
    example: '3379714',
  }),
}).openapi('Source', { description: 'Where a value comes from.' })

export const ReferenceSchema = z.object({
  bibcode: z.string().optional().openapi({ example: '2025A&A...700A..11M' }),
  label: z.string().optional().openapi({ example: 'Suárez Mascareño et al. 2025' }),
  url: z.url().optional().openapi({ example: 'https://ui.adsabs.harvard.edu/abs/2025A&A...700A..11M/abstract' }),
}).openapi('Reference', { description: 'The publication a value comes from: an ADS bibcode, or a citation with a link.' })

export const CatalogSchema = z.object({
  id: z.string().openapi({ example: 'simbad' }),
  name: z.string().openapi({ example: 'SIMBAD' }),
  provider: z.string().openapi({ example: 'CDS, Strasbourg' }),
  release: z.string().nullable().openapi({ description: 'The catalog\'s active release, the one read.', example: '2026-10-14' }),
  license: z.string().nullable().openapi({ example: 'ODbL 1.0 (Open Database License)' }),
  citation: z.string().nullable().openapi({ description: 'How the catalog asks to be cited.' }),
  homepage_url: z.string().nullable(),
}).openapi('Catalog', {
  description: "A catalog a response draws on, with the release read and what its license asks of you. "
    + "SIMBAD's ODbL requires attribution.",
})

/** A path parameter naming an object: a name, a designation in any catalog, or an object id. */
export const IdentifierSchema = z.string()
  .trim()
  .min(1, 'An identifier must not be blank.')
  .max(200, 'An identifier must be at most 200 characters.')
  .regex(/^[^\u0000-\u001f\u007f]*$/, 'An identifier must not contain control characters.')
  // A lone surrogate (possible in JSON, not in a URL) isn't text PostgreSQL can store.
  .refine((text) => text.isWellFormed(), 'An identifier must be valid Unicode text.')

// --- Measurements ---------------------------------------------------------------------

export const ErrorEllipseSchema = z.object({
  kind: z.literal('error_ellipse'),
  major: z.number().nullable(),
  minor: z.number().nullable(),
  angle_deg: z.number().nullable().openapi({ description: 'Position angle of the major axis, east of north.' }),
  unit: z.string().openapi({ example: 'mas' }),
}).openapi('ErrorEllipse', { description: 'An error ellipse.' })

/**
 * Every unit a measurement is written in, as @arcosmos/astronomy reads it: the API and its
 * packages share one meaning for each (test/unit/units.test.ts holds every catalog to it).
 */
export const MEASUREMENT_UNITS = [
  'deg', 'arcmin', 'mas', 'mas/yr', 'km/s', 'km', 'pc', 'kpc', 'AU', 'd', 'Gyr', 'K', 'mag', 'dex', 'R_earth', 'M_earth',
  'R_sun', 'M_sun', 'L_sun', 'S_earth', 'log10(L_sun)', 'log10(cm/s^2)', 'M_jup', 'yr', 'W',
] as const

const SymmetricUncertaintySchema = z.object({
  kind: z.literal('symmetric'),
  value: z.number(),
}).openapi('SymmetricUncertainty', { description: 'A one-sigma error, in the value\'s unit.' })

export const UncertaintySchema = z.discriminatedUnion('kind', [
  SymmetricUncertaintySchema,
  z.object({
    kind: z.literal('asymmetric'),
    plus: z.number().nullable().openapi({ description: 'The upper error (>= 0), as published.' }),
    minus: z.number().nullable().openapi({ description: 'The lower error (<= 0), as published.' }),
  }).openapi('AsymmetricUncertainty', { description: 'Upper and lower errors, in the value\'s unit.' }),
  ErrorEllipseSchema,
  z.object({
    kind: z.literal('percentiles'),
    p16: z.number().nullable(),
    p84: z.number().nullable(),
  }).openapi('PercentileUncertainty', {
    description: '16th and 84th percentiles of a distribution whose median is the value.',
  }),
]).openapi('Uncertainty', { description: 'A measurement\'s uncertainty, in the form its catalog publishes.' })

export const MeasurementSchema = z.object({
  quantity: z.string().openapi({
    description: 'What was measured: parallax, proper_motion_ra, proper_motion_dec, radial_velocity, '
      + 'redshift, distance, effective_temperature, radius, mass, minimum_mass, metallicity, '
      + 'luminosity, log_luminosity, log_surface_gravity, age, orbital_period, semi_major_axis, eccentricity, '
      + 'inclination, equilibrium_temperature, insolation_flux, spectral_type, morphological_type, classification, '
      + 'angular_size_major_axis, angular_size_minor_axis, angular_size_position_angle, '
      + 'angular_diameter_limb_darkened, angular_diameter_uniform_disk, angular_diameter_limb_darkened_estimated, '
      + 'angular_diameter_estimate_chi2, magnitude_<system>_<band> (`magnitude_gaia_g`), magnitude_<band> '
      + '(`magnitude_v`), color_<system>_<band>_<band> (`color_johnson_b_v`), and others. '
      + 'A magnitude named by its band alone (`magnitude_u`, `_b`, `_v`, `_r`, `_i`, `_j`, `_h`, `_k`) is '
      + "one of SIMBAD's, compiled from the paper its reference names, so the band's exact system varies with "
      + 'the paper (R and I Johnson\'s or Cousins\', J, H and K 2MASS\'s or another survey\'s). Its `basis`, '
      + 'where SIMBAD gives one, says whether it is a Vega or an AB magnitude. '
      + '`classification` is the catalog\'s own code for the object\'s type (SIMBAD\'s main type, such as `LP?`), '
      + 'not the canonical type an object\'s `object_type` gives. '
      + '`proper_motion_ra` is mu_alpha* = mu_alpha cos(dec). '
      + "A star's angular diameter is limb-darkened when corrected for its darker edge, the diameter of the "
      + 'star itself; a uniform disk fitted to the data is a few percent smaller, depending on the wavelength. '
      + 'An `_estimated` diameter was not measured: JSDC computes it from the star\'s magnitudes and spectral '
      + 'type, through surface-brightness relations calibrated on measured diameters, and '
      + '`angular_diameter_estimate_chi2` says how far its estimates from different pairs of magnitudes disagree. '
      + "Gaia DR4's astrophysical parameters are model estimates too, so each quantity ends in `_estimated`: "
      + '`effective_temperature_estimated`, `log_surface_gravity_estimated`, `metallicity_estimated`, '
      + '`distance_estimated`, `extinction_gaia_g_estimated`, `reddening_gaia_bp_rp_estimated`, '
      + '`radius_estimated`, `luminosity_estimated`, `mass_estimated`, `age_estimated`, '
      + '`evolutionary_stage_estimated` and `spectral_type_estimated`. Their `basis` names the pipeline '
      + '(GSP-Phot, FLAME, ESP-UCD, ESP-ELS), and their uncertainty is the 16th and 84th percentiles ESA publishes '
      + '(`percentiles`), or none where ESA gives none. Gaia DR4 also gives `parallax_zero_point`, ESA\'s '
      + 'tentative zero-point for the source, to subtract from its parallax before computing a distance; '
      + '`class_probability_star`, `_quasar` and `_galaxy` (probabilities, not classifications); and '
      + '`photometric_variability`, its variability flag. '
      + "Gaia DR4's exoplanet candidates (`GET /exoplanets/candidates`) add an orbit's elements as its solution "
      + 'publishes them: `argument_of_periastron`, `longitude_of_ascending_node`, '
      + '`photocentre_semi_major_axis` (the orbit of the light\'s centre on the sky, an angle), '
      + "`radial_velocity_semi_amplitude` (the primary's), and `transit_duration`; from nss_masses, the "
      + "companion's `mass` and the primary's `host_mass`, and ESA's `exoplanet_candidate_probability` and "
      + '`low_mass_companion_probability` (that the companion is below 20 and 80 Jupiter masses).',
    example: 'parallax',
  }),
  value: z.union([z.number(), z.string()]).openapi({ description: 'The value as published.', example: 768.0665 }),
  unit: z.string().nullable().openapi({
    description: `Written one way for every catalog: ${
      MEASUREMENT_UNITS.map((u) => (u === 'S_earth' ? 'S_earth (flux relative to Earth\'s)' : u)).join(', ')
    }. Null for a dimensionless value or a label.`,
    example: 'mas',
  }),
  uncertainty: orNull(UncertaintySchema),
  limit: z.enum(['upper', 'lower']).optional().openapi({
    description: 'Set when the value is a limit rather than a measurement.',
  }),
  basis: z.string().optional().openapi({
    description: "What the value is of, or how it was obtained, in the catalog's words.",
    example: 'Msini',
  }),
  quality: z.string().optional().openapi({
    description: "The catalog's quality grade for the value (SIMBAD: A best to E worst).",
    example: 'A',
  }),
  note: z.string().optional().openapi({
    description: "The catalog's note on the value or the object, as published. JMDC's say how a diameter was "
      + 'derived and flag doubtful values, pulsating stars and binaries.',
    example: 'Time serie of pulsating Cepheid.',
  }),
  reference: ReferenceSchema.optional(),
  source: SourceSchema,
}).openapi('Measurement', {
  description: 'One value from one catalog record, exactly as published. Values are never converted, '
    + 'averaged or combined: a SIMBAD parallax and a CNS5 parallax are two measurements. '
    + 'A value the catalog leaves empty is omitted, never zeroed.',
})

export const DerivedValueSchema = z.object({
  quantity: z.string().openapi({ description: 'What the value is: so far `radius` or `distance`.', example: 'radius' }),
  value: z.number().openapi({ description: 'The value as computed, in full.', example: 46.35 }),
  unit: z.string().openapi({ description: 'Written as for measurements.', example: 'R_sun' }),
  uncertainty: orNull(SymmetricUncertaintySchema).openapi({
    description: 'One sigma, propagated to first order from the published errors of the inputs. Null when an '
      + 'input has no error.',
  }),
  method: openEnum([
    'angular_diameter_and_parallax', 'angular_diameter_and_distance',
    'estimated_angular_diameter_and_parallax', 'estimated_angular_diameter_and_distance',
    'luminosity_and_temperature', 'parallax', 'published_distance',
  ]).openapi({
    description: 'How the value was computed. The field that holds it describes each method.',
  }),
  inputs: z.array(MeasurementSchema).openapi({
    description: 'The published measurements the value was computed from, exactly as `measurements` lists them, '
      + 'with their sources and references.',
  }),
}).openapi('DerivedValue', {
  description: 'A value the API computes from published measurements, not one a catalog publishes. It names its '
    + 'method and its inputs, so it can be checked and recomputed.',
})

// --- Objects --------------------------------------------------------------------------

export const ObjectSummarySchema = z.object({
  id: z.uuid(),
  canonical_name: z.string().openapi({ example: 'Proxima Centauri b' }),
  object_type: z.string().nullable().openapi({ example: 'planet' }),
}).openapi('ObjectSummary')

export const PositionSchema = z.object({
  ra: z.number().openapi({ example: 217.39232147200883 }),
  dec: z.number().openapi({ example: -62.67607511676666 }),
  unit: z.literal('deg'),
  frame: z.string().nullable().openapi({ example: 'ICRS' }),
  epoch: z.number().nullable().openapi({ description: 'A Julian year; null when the source does not state it.', example: 2016 }),
  uncertainty: orNull(ErrorEllipseSchema),
  quality: z.string().optional(),
  reference: ReferenceSchema.optional(),
  source: orNull(SourceSchema),
}).openapi('Position')

const IdentifierEntrySchema = z.object({
  identifier: z.string().openapi({ example: 'Gaia DR3 5853498713190525696' }),
  namespace: z.string().openapi({ description: 'The catalog or scheme the identifier belongs to.', example: 'gaia_dr3' }),
  sources: z.array(SourceSchema.extend({ confidence: z.number(), method: z.string() }).openapi({
    description: 'A source that lists the identifier, and how it was linked to the object.',
  })),
}).openapi('Identifier', { description: 'One identifier as written, with every source that lists it.' })

const RelationSchema = z.object({
  relation: openEnum(['orbits', 'orbited_by']),
  object: ObjectSummarySchema,
  confidence: z.number(),
  method: z.string(),
  source: SourceSchema,
}).openapi('Relation')

const CatalogRecordSchema = z.object({
  catalog: z.string(),
  release: z.string().nullable(),
  record: z.string(),
  match: z.object({
    method: z.string().openapi({ description: 'How the record was matched to the object.' }),
    confidence: z.number(),
  }),
}).openapi('CatalogRecord', { description: 'A catalog record matched to the object.' })

export const ObjectSchema = z.object({
  id: z.uuid().openapi({ description: "Arcosmos's stable id for the object." }),
  canonical_name: z.string().openapi({ example: 'Proxima Centauri' }),
  object_type: z.string().nullable().openapi({ example: 'star' }),
  object_type_source: orNull(SourceSchema),
  position: orNull(PositionSchema),
  identifiers: z.array(IdentifierEntrySchema),
  relations: z.array(RelationSchema),
  measurements: z.array(MeasurementSchema),
  derived: z.array(DerivedValueSchema).openapi({
    description: 'Values the API computes from `measurements`, each with its method and inputs. Empty when the '
      + 'inputs a method needs are missing.\n\n'
      + '- `radius` by `angular_diameter_and_parallax`: a star\'s radius from its measured angular diameter and '
      + 'its parallax, `R = (theta / 2) * (1 / parallax)`. In solar radii that is '
      + '`theta / parallax * au / (2 R_sun)`, about `107.516 * theta / parallax` for both in mas, with '
      + '`au = 149,597,870.7 km` and the IAU nominal `R_sun = 695,700 km`. One sigma, to first order: '
      + '`sigma_R / R = sqrt((sigma_theta / theta)^2 + (sigma_parallax / parallax)^2)`.\n'
      + '  - The diameter is the most precise limb-darkened diameter (smallest relative error) among those that '
      + 'have a published error and lie between 1 and 1.2 times the uniform-disk diameter of the same '
      + 'measurement, when it gives one. A limb-darkening correction is never below 1 and stays under about 1.12 '
      + 'even for a fully darkened disk, so a value outside that range is not a diameter: JMDC has rows whose '
      + 'limb-darkened column holds the ratio of the two. A value whose note says its authors revised it in a '
      + 'later publication (`See values Updated in ...`, `... with markedly different values`) is skipped too, '
      + 'as are diameters a paper adopted rather than measured (2014ApJ...797..119M), three JMDC lists under the '
      + 'wrong star, two their own paper gives grounds to doubt (those of beta Sagittae and lambda Herculis, 1989ApJ...340.1103H), and '
      + 'those of a paper whose errors JMDC copied 10 to 100 times too small (2013MNRAS.434..437C).\n'
      + '  - A diameter from the literature compilation (`literature`, values copied by hand from papers) comes '
      + 'before any other: its values were chosen for the purpose, such as a red supergiant\'s near-infrared '
      + 'continuum diameter over a broad-band one, which measures the molecular layers around the star.\n'
      + '  - The parallax is SIMBAD\'s, the one it adopts for the star, else the most precise other one. It must '
      + 'be positive and at least 5 times its error, beyond which `1 / parallax` is a poor distance. When the '
      + 'literature compilation gives a usable parallax or a distance (below), its first usable one is used '
      + 'instead.\n'
      + '  - A star whose surface is extended or pulsates (Mira variables, Cepheids, red supergiants) has '
      + 'no single size: its diameter depends on the wavelength and the date. The diameter\'s `basis` gives the '
      + 'band and its `note` the catalog\'s caveats.\n'
      + '- `radius` by `estimated_angular_diameter_and_parallax`: the same formula and parallax, from an angular '
      + 'diameter estimated rather than measured (`angular_diameter_limb_darkened_estimated`, from JSDC). It is '
      + 'given only when no measured diameter qualifies, however precise the estimate: an estimate rests on '
      + 'relations calibrated on measured diameters. Nor is it given for a star with a published radius (a '
      + '`radius` among its `measurements`, in solar radii and not a limit), which comes before it. An estimate whose `angular_diameter_estimate_chi2` is above '
      + '5 is skipped, as JSDC itself flags those. Its error includes 2% for the method\'s biases. It is least '
      + 'reliable for stars unlike those the relations were calibrated on: supergiants, peculiar stars and '
      + 'unresolved binaries.\n'
      + '- `radius` by `angular_diameter_and_distance` or `estimated_angular_diameter_and_distance`: as the two '
      + 'above, at a `distance` the literature compilation gives (from a cluster or association the star belongs '
      + 'to, or parallaxes averaged): `R = theta * d * au / (2 R_sun)`, about `107.516 * theta * d` for theta in '
      + 'mas and d in kpc. The compilation lists a distance only where a star\'s radius should be computed at it, '
      + 'so its parallaxes (masers, say) and distances with an error come before the catalogs\' parallaxes, the '
      + 'first usable one it lists first; an asymmetric error counts as its larger side.\n'
      + '- `radius` by `luminosity_and_temperature`: by the Stefan-Boltzmann law, '
      + '`R / R_sun = sqrt(L / L_sun) * (5772 K / T)^2`, with the IAU nominal solar temperature, from a luminosity '
      + '(or `log_luminosity`) and an effective temperature that one publication in the literature compilation '
      + 'gives together. One sigma: `sigma_R / R = sqrt((sigma_L / 2L)^2 + (2 sigma_T / T)^2)`, or null when '
      + 'either has no error. A `log_luminosity` converts to `L` with each end of its error, '
      + '`10^(log L + sigma)` and `10^(log L - sigma)`, and the larger side is `sigma_L`. Among several '
      + 'publications, the first luminosity the compilation lists whose publication also gives a temperature. '
      + 'It is given only when no angular diameter can be placed: the luminosity rests on the distance and '
      + 'extinction its paper assumed, and the temperature on a model, so it is the least direct.\n'
      + '- `distance`, the object\'s distance from the Sun in parsecs, from one measurement:\n'
      + '  - by `parallax`: `1000 / parallax` for the parallax in mas, with one sigma '
      + '`d * sigma_parallax / parallax`. No zero-point correction is applied, Gaia DR4\'s included.\n'
      + '  - by `published_distance`: a published `distance` in pc, kpc or ly, converted to parsecs.\n'
      + '  - The measurement is the one the `radius` was computed at, when it was computed from an angular '
      + 'diameter, so the two agree. Else the one a radius would be computed at: the literature compilation\'s '
      + 'first usable parallax or distance, else SIMBAD\'s parallax, else the most precise other parallax, Gaia '
      + 'DR4\'s included, each at least 5 times its error. Else the first `distance` published, with or '
      + 'without an error. None is given when none of those is known: a parallax under 5 sigma gives no distance.\n\n'
      + 'The error of an input is its symmetric error, or the larger side of an asymmetric one; an error of '
      + 'zero counts as none. At most one `radius` is given, by the first method above that has its inputs, '
      + 'and at most one `distance`.\n\n'
      + 'Where the literature compilation gives several values of an input, its curators decide which is used '
      + 'by the order they list them in, not by their precision: a value superseded by a better measurement '
      + 'never leads, a more direct method comes first (a parallax before a kinematic distance, a temperature '
      + 'fitted to a spectrum before one adopted), published values come before preprints, and then the more '
      + 'precise and the newer. The values passed over are still listed in `measurements`.',
  }),
  sources: z.array(CatalogRecordSchema),
}).openapi('Object')

const NameMatchSchema = openEnum(['alias', 'name_variant', 'name', 'loose'])

export const CandidateSchema = z.object({
  id: z.uuid(),
  canonical_name: z.string(),
  object_type: z.string().nullable(),
  matched_identifier: z.string(),
  match: NameMatchSchema,
  confidence: z.number(),
  citations: z.number().int().nullable().openapi({
    description: 'How many publications SIMBAD lists for the object, a measure of how studied it is. Null for '
      + 'an object without a SIMBAD record.',
    example: 696,
  }),
}).openapi('Candidate', { description: 'Another object the query could name.' })

export const ResolutionSchema = z.discriminatedUnion('method', [
  z.object({
    query: z.string(),
    method: z.literal('object_id'),
    merged_from: z.uuid().optional().openapi({ description: 'Set when the requested id was merged into this object.' }),
  }).openapi('ResolutionById'),
  z.object({
    query: z.string(),
    method: z.literal('identifier'),
    matched_identifier: z.string(),
    namespace: z.string(),
    match: NameMatchSchema.openapi({
      description: "How the query relates to the object's own names: `name` is one of them "
        + 'as written (ignoring case and spaces), `name_variant` another spelling of one, '
        + '`alias` another of its identifiers. `loose` matched only with spaces and punctuation '
        + 'ignored (`Stephenson 218` for Stephenson 2-18), which is tried among names, not '
        + 'designations, and only when nothing matches otherwise.',
    }),
    confidence: z.number(),
    matched_by: z.string(),
    source_catalog: z.string(),
    chosen_by: openEnum(['citations']).optional().openapi({
      description: 'Set when other objects match the query as well as this one, and it was chosen because '
        + 'SIMBAD lists at least 10 times as many publications for it as for the next ("M 87" is the galaxy). '
        + 'They are in `other_candidates`, with their `citations`. Without such a lead, the query is ambiguous.',
    }),
    other_candidates: z.array(CandidateSchema),
  }).openapi('ResolutionByIdentifier'),
]).openapi('Resolution', { description: 'How the request was resolved to an object.' })

const MetadataSchema = z.object({
  api_version: z.literal('v1'),
  generated_at: z.iso.datetime(),
  resolution: ResolutionSchema,
  catalogs: z.array(CatalogSchema),
}).openapi('ObjectMetadata')

export const ObjectResponseSchema = z.object({
  data: ObjectSchema,
  metadata: MetadataSchema,
}).openapi('ObjectResponse')

// --- Lists about a target -------------------------------------------------------------
//
// Routes under /objects/{identifier}/ resolve the identifier like /objects does, then
// return a list in `data`. Their metadata says how the target was resolved.

export const targetMetadata = {
  api_version: z.literal('v1'),
  generated_at: z.iso.datetime(),
  resolution: ResolutionSchema,
  target: ObjectSummarySchema,
  catalogs: z.array(CatalogSchema),
}

export const PageSchema = z.object({
  limit: z.number().int(),
  total: z.number().int().openapi({ description: 'How many results the query has across all pages.' }),
  next_cursor: z.string().nullable().openapi({
    description: 'Pass as `cursor` to get the next page. Null on the last page.',
  }),
}).openapi('Page', { description: 'Results come in pages, in a fixed order.' })

export const PlanetSchema = z.object({
  id: z.uuid(),
  canonical_name: z.string().openapi({ example: 'TRAPPIST-1 e' }),
  object_type: z.string().nullable().openapi({ example: 'planet' }),
  relation: z.object({
    confidence: z.number(),
    method: z.string().openapi({ example: 'catalog_record' }),
    source: SourceSchema,
  }).openapi({ description: 'How the planet is known to orbit the target: the catalog that says so, and how it was linked.' }),
  measurements: z.array(MeasurementSchema),
}).openapi('Planet')

export const PlanetsResponseSchema = z.object({
  data: z.array(PlanetSchema),
  metadata: z.object(targetMetadata).openapi('PlanetsMetadata'),
}).openapi('PlanetsResponse')

export const DistanceSchema = z.object({
  value: z.number().openapi({ example: 1.2958 }),
  unit: z.literal('pc'),
  uncertainty: orNull(SymmetricUncertaintySchema),
}).openapi('Distance', {
  description: 'A distance derived from parallax (1000 / parallax in mas), not published by a catalog. Its '
    + 'uncertainty is propagated to first order from the parallax errors; null when an error is missing.',
})

export const StarPositionSchema = z.object({
  ra: z.number(),
  dec: z.number(),
  unit: z.literal('deg'),
  frame: z.literal('ICRS'),
  epoch: z.number().nullable().openapi({ description: 'The epoch of the published position, as a Julian year.' }),
}).openapi('StarPosition')

export const ParallaxSchema = z.object({
  value: z.number().openapi({ example: 768.0665391873573 }),
  unit: z.literal('mas'),
  uncertainty: orNull(SymmetricUncertaintySchema),
}).openapi('Parallax')

/**
 * The shared SymmetricUncertainty component, or null: the very schema Distance uses for its
 * uncertainty, so the document keeps one SymmetricUncertainty component.
 */
const symmetricOrNull = DistanceSchema.shape.uncertainty

export const MagnitudeSchema = z.object({
  value: z.number().openapi({ example: 8.984749 }),
  unit: z.literal('mag'),
  uncertainty: symmetricOrNull.openapi({
    description: 'The one-sigma error as the catalog publishes it; null when it publishes none, or when the '
      + 'nearby-stars table does not carry it (see the field).',
  }),
}).openapi('Magnitude', {
  description: 'A magnitude as a catalog publishes it, never converted. The star\'s `source` names the catalog '
    + 'and record.',
})

export const DerivedMagnitudeSchema = z.object({
  value: z.number().openapi({ example: 13.4117 }),
  unit: z.literal('mag'),
  uncertainty: symmetricOrNull.openapi({
    description: 'One sigma, propagated to first order from the published errors of the inputs. Null when an '
      + 'input\'s error is not available (see the field).',
  }),
}).openapi('DerivedMagnitude', {
  description: 'A magnitude or color the API computes from published values, not one a catalog publishes. The '
    + 'field that holds it states the method.',
})

export const AbsoluteMagnitudeSchema = DerivedMagnitudeSchema.extend({
  parallax_uncertainty: symmetricOrNull.openapi({
    description: 'The parallax\'s share of the uncertainty alone, `5 / ln(10) * sigma_parallax / parallax` '
      + '(about `2.1715 / parallax_over_error`). It is given even when G\'s error is not, and is then usually most '
      + 'of the full uncertainty: Gaia G errors here are under 0.004 mag for nine stars in ten, while the parallax '
      + 'share is about 0.0075 mag for the median GCNS star. Null when the parallax has no published error.',
  }),
}).openapi('AbsoluteMagnitude', {
  description: 'An absolute magnitude the API derives from an apparent magnitude and a parallax.',
})

export const StarPhotometrySchema = z.object({
  g_mag: orNull(MagnitudeSchema).openapi({
    description: 'Gaia G, as the row\'s catalog publishes it. CNS5 rows: CNS5\'s `Gmag`, Gaia EDR3 G as corrected '
      + 'by CNS5 (for a source in both catalogs it differs from GCNS\'s by up to about 0.03 mag, at G near 20), '
      + 'with CNS5\'s error. GCNS rows: Gaia EDR3 `phot_g_mean_mag`, whose error GCNS gives only as a flux over '
      + 'error ratio, which this table does not carry, so `uncertainty` is null. Null when there is no Gaia G: '
      + 'stars too bright for Gaia (Sirius A, Vega, Altair), most of which have `g_mag_from_hip` instead, and '
      + 'others Gaia did not measure.',
  }),
  bp_mag: orNull(MagnitudeSchema).openapi({
    description: 'Gaia EDR3 BP, as the row\'s catalog publishes it. The nearby-stars table does not carry its '
      + 'error, so `uncertainty` is null; `GET /objects/{identifier}` lists CNS5\'s BP with its error.',
  }),
  rp_mag: orNull(MagnitudeSchema).openapi({
    description: 'Gaia EDR3 RP, as the row\'s catalog publishes it. Its error is not carried either.',
  }),
  bp_rp: orNull(DerivedMagnitudeSchema).openapi({
    description: 'Derived: the color `BP - RP`, `bp_mag` minus `rp_mag`, to 1e-9 mag (the magnitudes have at most 7 '
      + 'decimals, so this is their exact decimal difference: 4.7995 - 3.3206 is 1.4789). `uncertainty` is null '
      + 'because BP\'s and RP\'s errors are not carried. No reddening correction is applied. Null when either '
      + 'magnitude is missing.',
  }),
  absolute_g_mag: orNull(AbsoluteMagnitudeSchema).openapi({
    description: 'Derived: the absolute G magnitude `M_G = G + 5 log10(parallax / mas) - 10`, which is '
      + '`G - 5 log10(d / 10 pc)` at `d = 1000 / parallax`. Its one sigma, to first order, is '
      + '`sqrt(sigma_G^2 + (5 / ln(10) * sigma_parallax / parallax)^2)`. `uncertainty` is null when G\'s error is '
      + 'not available (every GCNS row); `parallax_uncertainty` still gives the parallax term. The parallax may '
      + 'come from another source than G: CNS5 adopts one parallax per star (Gaia, Hipparcos or ground-based). '
      + 'No extinction correction (see `GET /stars`). Null unless the star has both G and a parallax.',
  }),
  g_mag_from_hip: orNull(MagnitudeSchema).openapi({
    description: 'G estimated from Hipparcos photometry, as CNS5 publishes it (`GHIPmag`: the Hipparcos Hp '
      + 'magnitude converted to the G band), with CNS5\'s error. Not a Gaia measurement, and not interchangeable '
      + 'with `g_mag`: CNS5 gives it only for the Hipparcos stars it has no Gaia G for, such as Sirius A, Vega and '
      + 'Altair, about 140 rows, so a star has one or the other. Null on every other row, GCNS\'s included.',
  }),
  g_rp_from_hip: orNull(MagnitudeSchema).openapi({
    description: 'The color G - RP computed from Hipparcos V and I, as CNS5 publishes it (`G-RPHIP`), with CNS5\'s '
      + 'error. Given for the same stars as `g_mag_from_hip`, which have no Gaia BP or RP, so no `bp_rp`. Not '
      + 'the same color as `bp_rp`: G - RP spans about a third of BP - RP\'s range for the same stars.',
  }),
  absolute_g_mag_from_hip: orNull(AbsoluteMagnitudeSchema).openapi({
    description: 'Derived: the absolute G magnitude as `absolute_g_mag` gives it, from `g_mag_from_hip` instead of '
      + 'Gaia G, `g_mag_from_hip + 5 log10(parallax / mas) - 10`, with the same first-order uncertainty from '
      + 'CNS5\'s error for `g_mag_from_hip`. `GET /stars` bounds and sorts on `absolute_g_mag` alone. Null unless '
      + 'the star has `g_mag_from_hip` and a parallax.',
  }),
}).openapi('StarPhotometry', {
  description: 'Gaia G, BP and RP as published, CNS5\'s G and G - RP from Hipparcos for the stars Gaia has no G '
    + 'for, and the color and absolute magnitudes derived from them.',
})

export const NearbyStarSchema = z.object({
  object: orNull(ObjectSummarySchema.extend({
    matched_by: openEnum(['catalog_record', 'shared_gaia_dr3']).openapi({
      description: '`catalog_record`: identity sync linked this catalog record to the object. '
        + '`shared_gaia_dr3`: SIMBAD lists the star\'s Gaia DR3 source for the object.',
    }),
  }).openapi({ description: 'The Arcosmos object for the star, when one is known. Request it from /objects by id.' })),
  designations: z.object({
    cns5: z.number().int().nullable(),
    gj: z.string().nullable().openapi({ description: 'Gliese-Jahreiss number, from CNS5.' }),
    component: z.string().nullable().openapi({ description: 'Component of a multiple system, from CNS5.' }),
    hip: z.number().int().nullable(),
    gaia_dr3: z.string().nullable().openapi({ description: 'Gaia DR3 source_id, as a string (it exceeds 2^53).' }),
  }),
  position: orNull(StarPositionSchema).openapi({ description: 'As published. Null for the Sun.' }),
  parallax: orNull(ParallaxSchema).openapi({ description: 'As published. Null for the Sun.' }),
  distance: DistanceSchema,
  distance_from_sun: DistanceSchema,
  planet_count: z.number().int().openapi({
    description: 'How many planets the NASA Exoplanet Archive lists for the star (so 0 for the Sun, whose '
      + 'planets come from the Solar System compilation). `/objects/{id}/planets` lists them, the Sun\'s too.',
    example: 2,
  }),
  photometry: StarPhotometrySchema,
  source: SourceSchema,
}).openapi('NearbyStar', {
  description: 'A star found by a 3D search. `distance` is from the search center and `distance_from_sun` from '
    + 'the Sun; both are derived from parallaxes (see Distance), not published. `photometry` is as `GET /stars` '
    + 'gives it.',
})

export const NearbyCenterSchema = z.object({
  object: ObjectSummarySchema,
  via: openEnum(['target', 'host_star']).openapi({
    description: '`host_star` when the object asked for is a planet, so the star it orbits stands in for it.',
  }),
  position: orNull(StarPositionSchema).openapi({ description: 'Null for the Sun.' }),
  distance_from_sun: DistanceSchema,
  source: SourceSchema,
}).openapi('NearbyCenter', { description: 'The star in the nearby-stars table that stands for an object.' })

const DistanceEchoSchema = z.object({
  value: z.number().openapi({ example: 10 }),
  unit: z.enum(['pc', 'ly']).openapi({ example: 'ly' }),
  pc: z.number().openapi({ description: 'In parsecs.', example: 3.0660139378 }),
})

const CoverageSchema = z.object({
  volume_radius_pc: z.number().openapi({ example: 100 }),
  sphere_inside_volume: z.boolean(),
}).openapi('Coverage', {
  description: 'The nearby-stars table covers a sphere of `volume_radius_pc` around the Sun. '
    + '`sphere_inside_volume` is false when part of the search sphere lies beyond it, so stars '
    + 'there are missing from the results.',
})

const hasPlanetsEcho = z.boolean().openapi({ description: 'Whether only stars with known planets were returned.' })

export const NearbyResponseSchema = z.object({
  data: z.array(NearbyStarSchema),
  metadata: z.object({
    ...targetMetadata,
    center: NearbyCenterSchema,
    query: z.object({ radius: DistanceEchoSchema, has_planets: hasPlanetsEcho }),
    coverage: CoverageSchema,
    page: PageSchema,
  }).openapi('NearbyMetadata'),
}).openapi('NearbyResponse')

export const PointNearbyResponseSchema = z.object({
  data: z.array(NearbyStarSchema),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    center: z.object({
      position: StarPositionSchema,
      distance_from_sun: DistanceSchema,
    }).openapi('PointCenter', { description: 'The point the search is centered on, as given (its uncertainty is null).' }),
    query: z.object({
      ra: z.number(),
      dec: z.number(),
      distance: DistanceEchoSchema,
      radius: DistanceEchoSchema,
      has_planets: hasPlanetsEcho,
    }),
    coverage: CoverageSchema,
    page: PageSchema,
    catalogs: z.array(CatalogSchema),
  }).openapi('PointNearbyMetadata'),
}).openapi('PointNearbyResponse')

export const DistanceBetweenResponseSchema = z.object({
  data: z.object({
    distance: DistanceSchema,
    from: NearbyCenterSchema,
    to: NearbyCenterSchema,
  }).openapi({
    description: '`distance` is the straight-line distance between the two stars, derived from their parallaxes '
      + '(see Distance).',
  }),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    resolution: z.object({ from: ResolutionSchema, to: ResolutionSchema }),
    catalogs: z.array(CatalogSchema),
  }).openapi('DistanceBetweenMetadata'),
}).openapi('DistanceBetweenResponse')

// --- Errors ---------------------------------------------------------------------------

// Each error declares the exact `details` it carries, if any. A loose record type would
// leave clients guessing, and TanStack Start can't check it is serializable.

/** The `error` member of an error body. */
function errorBody<const Code extends string>(code: Code) {
  return z.object({ code: z.literal(code), message: z.string() })
}

export const InvalidRequestSchema = z.object({
  error: errorBody('invalid_request').extend({
    details: z.object({
      target: z.string().openapi({ description: 'The part of the request that failed: param, query, json or header.', example: 'param' }),
      issues: z.array(z.object({
        path: z.string().openapi({ example: 'identifier' }),
        message: z.string().openapi({ example: 'An identifier must not be blank.' }),
      })),
    }),
  }),
}).openapi('InvalidRequestError', { description: 'The request failed validation. `details.issues` says what is wrong.' })

export const NotFoundSchema = z.object({ error: errorBody('not_found') }).openapi('NotFoundError')

export const SuggestionSchema = z.object({
  id: z.uuid(),
  canonical_name: z.string(),
  object_type: z.string().nullable(),
  name: z.string().openapi({ description: 'The name of the object that looks like the query.', example: 'Betelgeuse' }),
  similarity: z.number().openapi({
    description: 'How alike the name and the query are, from 0.3 to 1: the trigram similarity of the two with '
      + 'spaces and punctuation removed.',
    example: 0.47,
  }),
  citations: z.number().int().nullable().openapi({
    description: 'How many publications SIMBAD lists for the object. Null without a SIMBAD record.',
    example: 1804,
  }),
}).openapi('Suggestion', {
  description: 'An object whose name looks like a query nothing matched. A suggestion, not a match: resolve it by '
    + 'its id.',
})

export const UnknownIdentifierSchema = z.object({
  error: errorBody('not_found').extend({
    details: z.object({
      suggestions: z.array(SuggestionSchema).openapi({
        description: 'Objects whose names look like the identifier ("Betelguese" suggests Betelgeuse), most alike '
          + 'first, up to 5. Only names are compared, not designations; empty when none is close.',
      }),
    }).optional().openapi({ description: 'Given for a name or designation; not for an object id.' }),
  }),
}).openapi('UnknownIdentifierError', {
  description: 'No object is known by the identifier, even ignoring case, spacing and punctuation. '
    + '`details.suggestions` offers names that look like it; none is taken for it.',
})
export const InvalidApiKeySchema = z.object({ error: errorBody('invalid_api_key') }).openapi('InvalidApiKeyError', {
  description: 'The request sent an API key that is malformed, unknown or revoked.',
})
export const ApiKeyRequiredSchema = z.object({ error: errorBody('api_key_required') }).openapi('ApiKeyRequiredError', {
  description: 'The request sent no API key. Every route needs one.',
})
export const RateLimitedSchema = z.object({ error: errorBody('rate_limited') }).openapi('RateLimitedError', {
  description: 'The key made too many requests in a short time, or the address sent too many keys that don\'t work. '
    + 'Retry after the seconds `Retry-After` gives.',
})
export const QuotaExceededSchema = z.object({
  error: errorBody('quota_exceeded').extend({
    details: z.object({
      plan: z.string().openapi({ description: 'The account\'s plan.', example: 'free' }),
      limit: z.number().int().openapi({ description: 'Requests the plan allows a month.', example: 10000 }),
      used: z.number().int().openapi({ description: 'Requests counted this month.', example: 10000 }),
      resets_at: z.iso.datetime().openapi({ description: 'When the next month starts, in UTC.' }),
    }),
  }),
}).openapi('QuotaExceededError', {
  description: 'The account has used the requests its plan allows this month. `Retry-After` gives the seconds '
    + 'until the next month starts.',
})
export const ForbiddenSchema = z.object({ error: errorBody('forbidden') }).openapi('ForbiddenError')
const InternalErrorSchema = z.object({ error: errorBody('internal_error') }).openapi('InternalError')
const UnavailableSchema = z.object({ error: errorBody('unavailable') }).openapi('UnavailableError')
export const OutsideCoverageSchema = z.object({ error: errorBody('outside_coverage') }).openapi('OutsideCoverageError')
export const UnsupportedMediaTypeSchema = z.object({ error: errorBody('unsupported_media_type') }).openapi('UnsupportedMediaTypeError')

export const AmbiguousSchema = z.object({
  error: errorBody('ambiguous_identifier').extend({
    details: z.object({ candidates: z.array(CandidateSchema) }),
  }),
}).openapi('AmbiguousIdentifierError')

/** A JSON response for a route's `responses`. */
export function json<T extends z.ZodType>(schema: T, description: string) {
  return { content: { 'application/json': { schema } }, description }
}

/** The errors any route can return. */
const retryAfter = {
  'Retry-After': {
    description: 'Seconds to wait before trying again.',
    schema: { type: 'integer' as const, example: 10 },
  },
}

/** The 429 of a route that counts toward no quota: the account routes (quota.ts). */
export const rateLimitedResponse = {
  ...json(RateLimitedSchema, 'Too many requests from this account\'s keys in a short time.'),
  headers: retryAfter,
}

export const commonErrors = {
  401: json(z.union([ApiKeyRequiredSchema, InvalidApiKeySchema]),
    'The request sent no API key, or one that is malformed, unknown or revoked.'),
  429: {
    ...json(z.union([RateLimitedSchema, QuotaExceededSchema]),
      'Too many requests from this account\'s keys in a short time, or the account has used its monthly quota.'),
    headers: retryAfter,
  },
  500: json(InternalErrorSchema, 'The request failed on our side.'),
  503: json(UnavailableSchema, 'The database is not configured or cannot be reached.'),
}

// --- Types ----------------------------------------------------------------------------

export type Source = z.infer<typeof SourceSchema>
export type Reference = z.infer<typeof ReferenceSchema>
export type CatalogInfo = z.infer<typeof CatalogSchema>
export type Uncertainty = z.infer<typeof UncertaintySchema>
export type Measurement = z.infer<typeof MeasurementSchema>
export type DerivedValue = z.infer<typeof DerivedValueSchema>
export type Resolution = z.infer<typeof ResolutionSchema>
export type Candidate = z.infer<typeof CandidateSchema>
export type Suggestion = z.infer<typeof SuggestionSchema>
export type ObjectResponse = z.infer<typeof ObjectResponseSchema>
export type ObjectSummary = z.infer<typeof ObjectSummarySchema>
export type Position = z.infer<typeof PositionSchema>
export type Planet = z.infer<typeof PlanetSchema>
export type NearbyStar = z.infer<typeof NearbyStarSchema>
export type StarPhotometry = z.infer<typeof StarPhotometrySchema>
export type NearbyResponse = z.infer<typeof NearbyResponseSchema>
