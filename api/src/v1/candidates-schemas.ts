// The shapes the exoplanet candidate routes return (GET /exoplanets/candidates, its one-candidate
// form, and GET /objects/{identifier}/exoplanet-candidates), as Zod schemas. Shared shapes
// (Measurement, ObjectSummary, Position, Page, Catalog) come from schemas.ts.
import { z } from '@hono/zod-openapi'
import { openEnum } from './open-enums.ts'
import { DISTANCE, quantityEchoSchema } from './quantities.ts'
import {
  CatalogSchema, MeasurementSchema, ObjectSummarySchema, PageSchema, PositionSchema, SourceSchema, targetMetadata,
} from './schemas.ts'

/** A named schema, or null (see orNull in schemas.ts: `.nullable()` would leak null into the component). */
function orNull<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.null()])
}

/** How a candidate was found, by its id's prefix. */
export const CANDIDATE_METHODS = {
  astrometry: 'Gaia-ASOI-',
  transit: 'Gaia-TROI-',
  radial_velocity: 'Gaia-RVOI-',
} as const
export type CandidateMethod = keyof typeof CANDIDATE_METHODS

export const CANDIDATE_SORT_KEYS = ['id', 'distance'] as const
export type CandidateSortKey = (typeof CANDIDATE_SORT_KEYS)[number]

const CandidateSolutionSchema = z.object({
  table: openEnum([
    'nss_two_body_orbit', 'nss_two_body_orbit_supp', 'nss_multiple_orbits', 'nss_multiple_orbits_supp',
    'vari_planetary_transit',
  ]).openapi({ description: 'The Gaia DR4 table the solution is a row of.', example: 'nss_two_body_orbit' }),
  solution_type: z.string().nullable().openapi({
    description: "The solution's type as ESA writes it (`Orbital`, `OrbitalAlternative`, `SB1`, ...); null for a "
      + 'transit.',
    example: 'Orbital',
  }),
  measurements: z.array(MeasurementSchema).openapi({
    description: "The solution's values as published, each with its error: the orbit's period, eccentricity, "
      + 'inclination, argument of periastron, longitude of the ascending node, the photocentre\'s semi-major axis '
      + '(an angle, in mas), the primary\'s radial-velocity semi-amplitude, and the solution\'s own parallax; a '
      + "second orbit's with `basis` saying so; or a transit's period and duration.",
  }),
  source: SourceSchema,
}).openapi('ExoplanetCandidateSolution', {
  description: 'One Gaia DR4 solution for the candidate\'s source. `source.record` is the record of every row the '
    + 'table has for the source, which `GET /catalogs/{id}/records/{key}` gives with all of its columns.',
})

const CandidateMassesSchema = z.object({
  combination_method: z.string().nullable().openapi({
    description: 'Which solutions the masses were derived from, as ESA writes it (`ORBITAL_M1`, `SB1_M1`, ...).',
    example: 'ORBITAL_M1',
  }),
  measurements: z.array(MeasurementSchema).openapi({
    description: 'The companion\'s `mass` (m2) with its 16th and 84th percentiles; where ESA gives no single mass, '
      + 'a lower and an upper limit (`m2_lower`, `m2_upper`), each noted with what it is; the primary\'s '
      + '`host_mass` (m1); and ESA\'s probabilities that the companion is less massive than 20 and 80 Jupiter '
      + 'masses. Each note carries ESA\'s warning flags.',
  }),
  source: SourceSchema,
}).openapi('ExoplanetCandidateMasses', { description: 'One row of Gaia DR4\'s nss_masses for the candidate\'s source.' })

const CandidateValidationSchema = z.object({
  table: openEnum([
    'nss_orbital_alternative_validation_criteria_k1_a0', 'nss_orbital_alternative_validation_criteria_k1_a23',
    'nss_orbital_alternative_validation_criteria_k2_a0',
  ]).openapi({ example: 'nss_orbital_alternative_validation_criteria_k1_a0' }),
  solution_type: z.string().nullable().openapi({ example: 'OrbitalAlternative' }),
  strict_sample: z.boolean().nullable().openapi({ description: 'Whether ESA puts the solution in its strict sample.' }),
  gold_sample: z.boolean().nullable().openapi({ description: 'Whether ESA puts the solution in its gold sample.' }),
  tier: z.string().nullable().openapi({
    description: "The companion mass range (by its dark-companion mass) ESA's mixture model places it in.",
    example: 'T1',
  }),
  white_dwarf_candidate: z.boolean().nullable().openapi({
    description: 'Whether ESA finds the companion may be a white dwarf.',
  }),
  measurements: z.array(MeasurementSchema).openapi({
    description: 'The companion\'s dark-inversion `mass` (m2_dark, in Jupiter masses), where the table has one.',
  }),
  source: SourceSchema,
}).openapi('ExoplanetCandidateValidation', {
  description: "ESA's validation of an orbital solution (the nss_orbital_alternative_validation_criteria tables). "
    + 'Fields the table lacks are null.',
})

export const ExoplanetCandidateSchema = z.object({
  id: z.string().openapi({ description: "ESA's candidate id (`gaia_candidate_id`).", example: 'Gaia-ASOI-00012' }),
  method: openEnum(Object.keys(CANDIDATE_METHODS) as [CandidateMethod, ...CandidateMethod[]]).openapi({
    description: 'How Gaia found it, from the id\'s prefix: `astrometry` (Gaia-ASOI), `transit` (Gaia-TROI) or '
      + '`radial_velocity` (Gaia-RVOI).',
    example: 'astrometry',
  }),
  confirmed_as: z.string().nullable().openapi({
    description: 'The name the planet was confirmed under (`gaia_confirmed_id`), as published.',
    example: 'Gaia-4',
  }),
  known_system: z.string().nullable().openapi({
    description: 'The known system the source belongs to (`known_system`), as published.',
  }),
  selected_by: z.array(z.string()).openapi({
    description: 'The criteria that selected it (`origin`, split at semicolons), as ESA writes them: such as '
      + '`ExoProba`, `LowmassProba`, `PDark`, `M2Upper`, `KnownOrbit`, `Gaia DR3`, `Gaia DR4`.',
    example: ['ExoProba', 'Gaia DR4'],
  }),
  solution_types: z.array(z.string()).openapi({
    description: 'The solution types it rests on (`solution_type`, split at semicolons). A type starting `DR3` is a '
      + 'Gaia DR3 solution, which Arcosmos doesn\'t host.',
    example: ['Orbital'],
  }),
  flags: z.array(z.string()).openapi({
    description: "The words of ESA's `comments` that aren't candidate ids, as published: the kind of false positive "
      + 'a candidate was discarded as (`REJECTED`, `SPURIOUS`, `SB1`, `SB2`, `DIB`, `SIB`, ...), or `REVIEW`. '
      + 'Empty for a candidate ESA raised no doubt about.',
    example: [],
  }),
  related_candidates: z.array(z.string()).openapi({
    description: "Other candidates ESA's `comments` names: the same source's candidate by another method.",
    example: [],
  }),
  comments: z.string().nullable().openapi({ description: "ESA's `comments`, as published." }),
  host: orNull(ObjectSummarySchema).openapi({
    description: 'The object the candidate\'s source is, as `GET /objects/{identifier}` resolves its Gaia DR4 '
      + 'designation: the stored object its Gaia DR3 counterpart names, else the DR4 source as an object of its own.',
  }),
  gaia_source: z.object({
    designation: z.string().openapi({ example: 'Gaia DR4 2662295608063872' }),
    dr3_designation: z.string().nullable().openapi({
      description: "The source's probable Gaia DR3 counterpart, as `GET /objects/{identifier}` links the two: "
        + "ESA's cross-match (`dr3_source_id`), else the DR3 source of the same number where, moved to DR4's "
        + 'epoch, it lies within 1" of this source and their G magnitudes are within 1. Null when there is '
        + 'neither.',
      example: 'Gaia DR3 2662295608063872',
    }),
    dr3_matched_by: openEnum(['dr3_neighbourhood', 'same_source_id_and_position']).nullable().openapi({
      description: "How `dr3_designation` was found: `dr3_neighbourhood`, ESA's cross-match; "
        + '`same_source_id_and_position`, the same number confirmed by position and brightness. Null when '
        + '`dr3_designation` is.',
      example: 'dr3_neighbourhood',
    }),
    position: orNull(PositionSchema),
    measurements: z.array(MeasurementSchema).openapi({
      description: "The source's Gaia DR4 values as `GET /objects/{identifier}` gives them: parallax, the parallax "
        + 'zero-point, magnitudes, RUWE and class probabilities. ESA leaves gaia_source\'s parallax empty for '
        + 'some orbital solutions; the solution\'s own parallax is in `solutions`.',
    }),
  }).openapi({ description: "The candidate's source in Gaia DR4." }),
  parallax: orNull(MeasurementSchema).openapi({
    description: 'The parallax `distance_max` and `sort=distance` use, as published, with no zero-point correction: '
      + "gaia_source's, else that of the first solution in `solution_types` that has one (`basis` names its type, "
      + "and `source` its record). ESA leaves gaia_source's parallax empty for many sources with an orbital "
      + 'solution. Null when neither has one.',
  }),
  solutions: z.array(CandidateSolutionSchema).openapi({
    description: "Gaia DR4's orbital and transit solutions for the source, in table order.",
  }),
  masses: z.array(CandidateMassesSchema),
  validation: z.array(CandidateValidationSchema),
  source: SourceSchema,
}).openapi('ExoplanetCandidate', {
  description: 'One of Gaia DR4\'s exoplanet candidates: a companion Gaia found by its star\'s motion, a transit or '
    + 'a radial velocity, with the solutions it rests on. A candidate, not a confirmed planet: it is never an '
    + 'object of its own, nor listed by `GET /exoplanets` or `GET /objects/{identifier}/planets`. `source` is its '
    + 'row of the list.',
})

export const CandidateQuerySchema = z.object({
  method: z.array(z.enum(Object.keys(CANDIDATE_METHODS) as [CandidateMethod, ...CandidateMethod[]])).nullable(),
  flagged: z.enum(['include', 'exclude']),
  confirmed: z.enum(['include', 'exclude', 'only']),
  distance_max: quantityEchoSchema(DISTANCE).nullable(),
  sort: z.enum(CANDIDATE_SORT_KEYS),
  order: z.enum(['asc', 'desc']),
}).openapi('ExoplanetCandidateQuery', {
  description: 'The search as applied: every parameter, null when not given, defaults filled in.',
})

export const CandidateSearchResponseSchema = z.object({
  data: z.array(ExoplanetCandidateSchema),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    query: CandidateQuerySchema,
    page: PageSchema,
    catalogs: z.array(CatalogSchema),
  }).openapi('ExoplanetCandidateSearchMetadata'),
}).openapi('ExoplanetCandidateSearchResponse')

export const CandidateResponseSchema = z.object({
  data: ExoplanetCandidateSchema,
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    catalogs: z.array(CatalogSchema),
  }).openapi('ExoplanetCandidateMetadata'),
}).openapi('ExoplanetCandidateResponse')

export const ObjectCandidatesResponseSchema = z.object({
  data: z.array(ExoplanetCandidateSchema),
  metadata: z.object(targetMetadata).openapi('ObjectExoplanetCandidatesMetadata'),
}).openapi('ObjectExoplanetCandidatesResponse')

export type ExoplanetCandidate = z.infer<typeof ExoplanetCandidateSchema>
export type CandidateQuery = z.infer<typeof CandidateQuerySchema>
