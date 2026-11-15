// The shapes GET /api/v1/stars returns, as Zod schemas, and the vocabulary its parameters
// use. Shared shapes (NearbyStar's fields, Distance, Page, Catalog) come from schemas.ts.
import { z } from '@hono/zod-openapi'
import { DISTANCE, MAGNITUDE, quantityEchoSchema } from './quantities.ts'
import { CatalogSchema, DistanceSchema, NearbyStarSchema, PageSchema } from './schemas.ts'

/** A named schema, or null (see orNull in schemas.ts: `.nullable()` would leak null into the component). */
function orNull<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.null()])
}

/**
 * The shared SymmetricUncertainty component, or null: the very schema Distance uses for its
 * uncertainty, so the document keeps one SymmetricUncertainty component.
 */
const symmetricOrNull = DistanceSchema.shape.uncertainty

// --- Vocabulary -----------------------------------------------------------------------

export const SORT_KEYS = ['distance', 'g_mag', 'absolute_g_mag', 'bp_rp'] as const
export type SortKey = (typeof SORT_KEYS)[number]

// --- Results --------------------------------------------------------------------------

const MagnitudeSchema = z.object({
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

const DerivedMagnitudeSchema = z.object({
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

const AbsoluteMagnitudeSchema = DerivedMagnitudeSchema.extend({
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
      + 'stars too bright for Gaia (Sirius A, Vega, Altair) and others Gaia did not measure.',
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
      + 'No extinction correction (see the route description). Null unless the star has both G and a parallax.',
  }),
}).openapi('StarPhotometry', {
  description: 'Gaia G, BP and RP as published, and the color and absolute magnitude derived from them.',
})

const nearby = NearbyStarSchema.shape

export const StarSchema = z.object({
  object: nearby.object,
  designations: nearby.designations,
  position: nearby.position,
  parallax: nearby.parallax,
  distance_from_sun: nearby.distance_from_sun,
  planet_count: nearby.planet_count,
  photometry: StarPhotometrySchema,
  source: nearby.source,
}).openapi('Star', {
  description: 'A star in the nearby-stars table. `distance_from_sun` is derived from the parallax (see Distance), '
    + 'and `photometry` holds Gaia magnitudes as published plus values derived from them. `source` is the catalog '
    + 'row every published value here was read from.',
})

// --- Metadata -------------------------------------------------------------------------

const distanceEcho = quantityEchoSchema(DISTANCE).nullable()
const magnitudeEcho = quantityEchoSchema(MAGNITUDE).nullable()

export const StarQuerySchema = z.object({
  distance_min: distanceEcho,
  distance_max: distanceEcho,
  g_mag_min: magnitudeEcho,
  g_mag_max: magnitudeEcho,
  absolute_g_mag_min: magnitudeEcho,
  absolute_g_mag_max: magnitudeEcho,
  bp_rp_min: magnitudeEcho,
  bp_rp_max: magnitudeEcho,
  parallax_over_error_min: z.number().nullable(),
  has_planets: z.boolean().openapi({ description: 'Whether only stars with known planets were returned.' }),
  sort: z.enum(SORT_KEYS),
  order: z.enum(['asc', 'desc']),
}).openapi('StarQuery', {
  description: 'The search as applied: every parameter, null when not given, defaults filled in. A bound is '
    + 'echoed as given and in the unit it is compared in, under that unit\'s name: '
    + '`{ "value": 50, "unit": "ly", "pc": 15.33 }`, `{ "value": -1, "unit": "mag", "mag": -1 }`.',
})

export const StarSearchResponseSchema = z.object({
  data: z.array(StarSchema),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    query: StarQuerySchema,
    page: PageSchema,
    catalogs: z.array(CatalogSchema),
  }).openapi('StarSearchMetadata'),
}).openapi('StarSearchResponse')

export type Star = z.infer<typeof StarSchema>
export type StarPhotometry = z.infer<typeof StarPhotometrySchema>
export type StarQuery = z.infer<typeof StarQuerySchema>
