// The shapes GET /api/v1/stars returns, as Zod schemas, and the vocabulary its parameters
// use. Shared shapes (NearbyStar's fields, photometry included, Distance, Page, Catalog)
// come from schemas.ts.
import { z } from '@hono/zod-openapi'
import { DISTANCE, MAGNITUDE, quantityEchoSchema } from './quantities.ts'
import { CatalogSchema, NearbyStarSchema, PageSchema } from './schemas.ts'

// --- Vocabulary -----------------------------------------------------------------------

export const SORT_KEYS = ['distance', 'g_mag', 'absolute_g_mag', 'bp_rp'] as const
export type SortKey = (typeof SORT_KEYS)[number]

// --- Results --------------------------------------------------------------------------

const nearby = NearbyStarSchema.shape

export const StarSchema = z.object({
  object: nearby.object,
  designations: nearby.designations,
  position: nearby.position,
  parallax: nearby.parallax,
  distance_from_sun: nearby.distance_from_sun,
  planet_count: nearby.planet_count,
  photometry: nearby.photometry,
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
export type StarQuery = z.infer<typeof StarQuerySchema>
