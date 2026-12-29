// The shapes GET /api/v1/exoplanets returns, as Zod schemas, and the vocabulary its
// parameters use. Shared shapes (Measurement, ObjectSummary, Page, Catalog) come from
// schemas.ts.
import { z } from '@hono/zod-openapi'
import {
  DISTANCE, INSOLATION, PERIOD, PLANET_MASS, PLANET_RADIUS, TEMPERATURE, quantityEchoSchema,
} from './quantities.ts'
import { CatalogSchema, DerivedValueSchema, MeasurementSchema, ObjectSummarySchema, PageSchema, SourceSchema } from './schemas.ts'

/** A named schema, or null (see orNull in schemas.ts: `.nullable()` would leak null into the component). */
function orNull<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.null()])
}

// --- Vocabulary -----------------------------------------------------------------------

/** discovery_method values, each the archive's `discoverymethod` in lower case with underscores. */
export const DISCOVERY_METHODS = {
  transit: 'Transit',
  radial_velocity: 'Radial Velocity',
  microlensing: 'Microlensing',
  imaging: 'Imaging',
  transit_timing_variations: 'Transit Timing Variations',
  eclipse_timing_variations: 'Eclipse Timing Variations',
  orbital_brightness_modulation: 'Orbital Brightness Modulation',
  pulsar_timing: 'Pulsar Timing',
  astrometry: 'Astrometry',
  pulsation_timing_variations: 'Pulsation Timing Variations',
  disk_kinematics: 'Disk Kinematics',
} as const
export type DiscoveryMethod = keyof typeof DISCOVERY_METHODS

/** mass_basis values, and the archive's `pl_bmassprov` values each stands for. */
export const MASS_BASES = {
  mass: ['Mass', 'Msin(i)/sin(i)'],
  msini: ['Msini'],
  mass_radius_relation: ['M-R relationship'],
} as const
export type MassBasis = keyof typeof MASS_BASES

export const SORT_KEYS = [
  'distance', 'name', 'radius', 'mass', 'orbital_period', 'equilibrium_temperature', 'insolation_flux', 'discovery_year',
  'host_distance',
] as const
export type SortKey = (typeof SORT_KEYS)[number]

// --- Results --------------------------------------------------------------------------

export const ExoplanetSchema = z.object({
  name: z.string().openapi({
    description: "The planet's name in the NASA Exoplanet Archive (`pl_name`), which `sort=name` orders by.",
    example: 'TRAPPIST-1 e',
  }),
  object: orNull(ObjectSummarySchema).openapi({
    description: "The planet's Arcosmos object, whose `canonical_name` may differ from the archive's name. "
      + 'Request it from `/objects/{identifier}` by id for its identifiers and every catalog\'s data. '
      + 'Null only while identity sync has not linked this row yet.',
  }),
  host: z.object({
    name: z.string().nullable().openapi({
      description: "The host's name in the archive (`hostname`).",
      example: 'TRAPPIST-1',
    }),
    object: orNull(ObjectSummarySchema).openapi({
      description: 'The Arcosmos object the planet orbits (its `orbits` relation, which identity sync builds '
        + "from the archive's host name). Null when no host is linked.",
    }),
  }).openapi({ description: 'The star (or other object) the planet orbits.' }),
  system_distance: orNull(MeasurementSchema).openapi({
    description: "The system's distance from the Sun (`sy_dist`), as the archive publishes it in this planet's row: "
      + 'the value `distance_min`, `distance_max` and `sort=distance` use. Null when the archive has none.',
  }),
  host_distance: orNull(DerivedValueSchema).openapi({
    description: "Derived: the host's distance from the Sun in parsecs, with its method and the measurement it came "
      + 'from: the value `host_distance_min`, `host_distance_max` and `sort=host_distance` use. It is the one '
      + "`GET /objects/{identifier}` gives the host in `derived` (see the Object schema's `derived`), except that "
      + "Gaia DR4's parallaxes aren't read: where `inputs` name neither `simbad` nor `literature`, or this is null, "
      + 'that route may give a distance from one. It can differ from `system_distance`, which is as the archive '
      + 'publishes it. Null when no catalog gives the host a usable parallax or a distance, or no host is linked.',
  }),
  measurements: z.array(MeasurementSchema).openapi({
    description: "Every value the archive publishes for the planet, as `GET /objects/{identifier}` returns them: "
      + 'orbit, radius, mass (`minimum_mass` when it is M sin i), equilibrium temperature, insolation, '
      + 'and discovery. A value the archive calculated rather than took from a paper has the reference '
      + '"Calculated Value".',
  }),
  source: SourceSchema,
}).openapi('Exoplanet', { description: 'A planet found by the search. `source` is the archive row it was read from.' })

// --- Metadata -------------------------------------------------------------------------

const range = <T extends z.ZodType>(schema: T) => schema.nullable()

export const ExoplanetQuerySchema = z.object({
  distance_min: range(quantityEchoSchema(DISTANCE)),
  distance_max: range(quantityEchoSchema(DISTANCE)),
  host_distance_min: range(quantityEchoSchema(DISTANCE)),
  host_distance_max: range(quantityEchoSchema(DISTANCE)),
  radius_min: range(quantityEchoSchema(PLANET_RADIUS)),
  radius_max: range(quantityEchoSchema(PLANET_RADIUS)),
  mass_min: range(quantityEchoSchema(PLANET_MASS)),
  mass_max: range(quantityEchoSchema(PLANET_MASS)),
  mass_basis: z.array(z.enum(Object.keys(MASS_BASES) as [MassBasis, ...MassBasis[]])).nullable(),
  orbital_period_min: range(quantityEchoSchema(PERIOD)),
  orbital_period_max: range(quantityEchoSchema(PERIOD)),
  equilibrium_temperature_min: range(quantityEchoSchema(TEMPERATURE)),
  equilibrium_temperature_max: range(quantityEchoSchema(TEMPERATURE)),
  insolation_flux_min: range(quantityEchoSchema(INSOLATION)),
  insolation_flux_max: range(quantityEchoSchema(INSOLATION)),
  discovery_method: z.array(z.enum(Object.keys(DISCOVERY_METHODS) as [DiscoveryMethod, ...DiscoveryMethod[]])).nullable(),
  discovery_year_min: z.number().int().nullable(),
  discovery_year_max: z.number().int().nullable(),
  calculated: z.enum(['include', 'exclude']),
  sort: z.enum(SORT_KEYS),
  order: z.enum(['asc', 'desc']),
}).openapi('ExoplanetQuery', {
  description: 'The search as applied: every parameter, null when not given, defaults filled in. A physical '
    + 'bound is echoed as given and in the unit it is compared in, under that unit\'s name: '
    + '`{ "value": 50, "unit": "ly", "pc": 15.33 }`.',
})

export const ExoplanetSearchResponseSchema = z.object({
  data: z.array(ExoplanetSchema),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    query: ExoplanetQuerySchema,
    page: PageSchema,
    catalogs: z.array(CatalogSchema),
  }).openapi('ExoplanetSearchMetadata'),
}).openapi('ExoplanetSearchResponse')

export type Exoplanet = z.infer<typeof ExoplanetSchema>
export type ExoplanetQuery = z.infer<typeof ExoplanetQuerySchema>
export type ExoplanetSearchResponse = z.infer<typeof ExoplanetSearchResponseSchema>
