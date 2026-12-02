// The shapes /objects/{identifier}/classifications and /types return, as Zod schemas (see
// schemas.ts for the shared ones). classifications.ts declares the routes that use them.
import { z } from '@hono/zod-openapi'
import { openEnum } from './open-enums.ts'
import { CatalogSchema, ReferenceSchema, SourceSchema, targetMetadata } from './schemas.ts'

function orNull<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.null()])
}

/**
 * Arcosmos's canonical object types, the values of `object_type` (the check constraint on
 * astronomical_objects.object_type), in the order the API lists them.
 */
export const CANONICAL_TYPES = [
  'star', 'brown_dwarf', 'multiple_star', 'planet', 'star_cluster', 'stellar_association', 'nebula',
  'galaxy', 'galaxy_group', 'galaxy_cluster', 'black_hole', 'transient',
] as const

export type CanonicalType = (typeof CANONICAL_TYPES)[number]

const canonicalType = openEnum(CANONICAL_TYPES)

const OTYPE = {
  description: 'SIMBAD\'s code for the type.',
  example: 'WR*',
}

/** The fields every description of a SIMBAD type has. */
const simbadTypeFields = {
  otype: z.string().openapi(OTYPE),
  label: z.string().openapi({ description: 'SIMBAD\'s short name for the type.', example: 'WolfRayet*' }),
  description: z.string().openapi({ description: 'What the type is, in SIMBAD\'s words.', example: 'Wolf-Rayet' }),
}

export const SimbadTypeRefSchema = z.object(simbadTypeFields).openapi('SimbadTypeRef', {
  description: 'A SIMBAD object type, named. `GET /types/{otype}` describes it in full.',
})

const simbadTypeShape = {
  ...simbadTypeFields,
  comment: z.string().nullable().openapi({
    description: 'SIMBAD\'s note on the type, such as what it includes. Null when it gives none.',
    example: 'SpT like W',
  }),
  candidate: z.boolean().openapi({
    description: 'Whether the type means "possibly X" rather than X (`WR?`, `Pl?`). Each candidate type stands '
      + 'for one confirmed type, `candidate_for`.',
    example: false,
  }),
  candidate_for: z.string().nullable().openapi({
    description: 'For a candidate type, the code of the type it is a candidate for. Null for other types.',
    example: null,
  }),
  path: z.array(z.string()).openapi({
    description: 'The type\'s place in SIMBAD\'s hierarchy: the codes from the most general type down to this one, '
      + 'as SIMBAD publishes it (`* > Ma* > sg* > s*b > WR*`, split). A candidate type shares the path of the type '
      + 'it is a candidate for, so its last code is `candidate_for`. Empty for the two types SIMBAD leaves out of '
      + 'its hierarchy, `?` (unknown) and `var` (variable).',
    example: ['*', 'Ma*', 'sg*', 's*b', 'WR*'],
  }),
  canonical_type: canonicalType.nullable().openapi({
    description: 'The Arcosmos canonical type this SIMBAD type maps to, as `object_type` gives it; `GET /types` '
      + 'lists the canonical types and what maps to each. Null for candidate types and for types that say how '
      + 'an object was detected rather than what it is (radio, infrared or X-ray source, ...). An object whose '
      + 'main type is a candidate can still be typed, by what its confirmed types share with it (see `GET /types`).',
    example: 'star',
  }),
}

export const SimbadTypeSchema = z.object(simbadTypeShape).openapi('SimbadType', {
  description: 'One of SIMBAD\'s object types, from its type vocabulary (SIMBAD\'s `otypedef` table).',
})

export const SimbadTypeDetailSchema = z.object({
  ...simbadTypeShape,
  ancestors: z.array(SimbadTypeRefSchema).openapi({
    description: 'The types above it in SIMBAD\'s hierarchy, most general first: `path` without its last code, '
      + 'named.',
  }),
  subtypes: z.array(SimbadTypeRefSchema).openapi({
    description: 'The confirmed types directly below it in SIMBAD\'s hierarchy. Empty for a candidate type.',
  }),
  candidate_types: z.array(SimbadTypeRefSchema).openapi({
    description: 'The candidate types for it (`WR?` for `WR*`). Empty for a candidate type.',
  }),
}).openapi('SimbadTypeDetail', { description: 'A SIMBAD object type, with its neighbours in SIMBAD\'s hierarchy named.' })

export const CanonicalTypeSchema = z.object({
  type: canonicalType.openapi({ description: 'The value `object_type` takes.', example: 'star' }),
  description: z.string().openapi({ description: 'What the type covers, and where Arcosmos takes it from.' }),
  simbad_types: z.array(z.string()).openapi({
    description: 'The codes of the SIMBAD types that map to it, in `simbad_types` order.',
    example: ['*', 'BY*', 'WR*'],
  }),
}).openapi('CanonicalType', { description: 'One of Arcosmos\'s canonical object types.' })

// --- Classifications ------------------------------------------------------------------

const OriginIdentifierSchema = z.object({
  identifier: z.string().openapi({
    description: 'The identifier as `GET /objects/{identifier}` lists it: padding collapsed and SIMBAD\'s class '
      + 'markers (`NAME`, `V*`, `*`) dropped.',
    example: 'V645 Cen',
  }),
  published: z.string().openapi({ description: 'The identifier as the origin text writes it.', example: 'V* V645 Cen' }),
  namespace: z.string().openapi({
    description: 'The kind of identifier, as `GET /objects/{identifier}` names it: `name`, `variable_star`, '
      + '`bayer_flamsteed`, `gaia_dr3`, or otherwise the catalog acronym, lowercased (`2mass`, `iras`).',
    example: 'variable_star',
  }),
})

export const ORIGIN_KINDS = ['identifier', 'reference', 'basic_data', 'unstated', 'other'] as const

export const ClassificationOriginSchema = z.object({
  published: z.string().nullable().openapi({
    description: 'SIMBAD\'s text for where the type came from, exactly as published. Null when SIMBAD gives none.',
    example: 'from id 2EUVE J1429-62.6 ; bibcode=2016ApJ...817....1J',
  }),
  kind: openEnum(ORIGIN_KINDS).openapi({
    description: 'Which of SIMBAD\'s forms the text takes, and so which fields are set:\n\n'
      + '- `identifier`: `from id X`, the type comes with one of the object\'s identifiers, `X` (for example, an '
      + 'IRAS designation goes with an infrared source). Some add ` ; bibcode=B`, a paper, given in `reference`.\n'
      + '- `reference`: `from bibcode ; bibcode=B`, the type comes from the paper `B`.\n'
      + '- `basic_data`: `from basic data`, SIMBAD attributes the type to its basic data for the object rather '
      + 'than to an identifier or a paper.\n'
      + '- `unstated`: SIMBAD gives no origin.\n'
      + '- `other`: text in none of these forms (about 0.05% of SIMBAD\'s, such as `from DR1 id Gaia ...`). Read '
      + '`published`; a bibcode at its end is still given in `reference`.',
    example: 'identifier',
  }),
  identifier: orNull(OriginIdentifierSchema).openapi({
    description: 'The identifier the type came with. Set only when `kind` is `identifier`.',
  }),
  reference: orNull(ReferenceSchema).openapi({
    description: 'The paper SIMBAD cites for the type (its `bibcode=`). Null when the text names none.',
  }),
}).openapi('ClassificationOrigin', {
  description: 'Where SIMBAD says a type came from: its text as published, and the same parsed.',
})

export const ClassificationSchema = z.object({
  otype: z.string().openapi({
    description: 'SIMBAD\'s code for the type, as published, less the trailing spaces a handful of its rows carry '
      + '(`*  `).',
    example: 'V*',
  }),
  definition: orNull(SimbadTypeSchema).openapi({
    description: 'The type as SIMBAD\'s vocabulary defines it, with its place in the hierarchy and the canonical '
      + 'type it maps to. Null for the few codes SIMBAD uses but its vocabulary doesn\'t define (`C?*`, `---`; '
      + 'about 7,000 of its 51 million classifications).',
  }),
  main: z.boolean().openapi({
    description: 'Whether this is SIMBAD\'s main type for the SIMBAD object `source.record` (see '
      + '`metadata.current_types.simbad_main`). The main type is nearly always among an object\'s classifications, '
      + 'and is marked on each origin it appears with.',
    example: false,
  }),
  origin: ClassificationOriginSchema,
  source: SourceSchema,
}).openapi('Classification', {
  description: 'One type SIMBAD assigns the object, from one origin. `source.record` is the SIMBAD object (oid) '
    + 'it is assigned to.',
})

const SimbadMainTypeSchema = z.object({
  otype: z.string().nullable().openapi({
    description: 'SIMBAD\'s code for the main type. Null when SIMBAD gives the object none.',
    example: 'PM*',
  }),
  definition: orNull(SimbadTypeSchema).openapi({
    description: 'The main type as SIMBAD\'s vocabulary defines it. Null when `otype` is null or not defined there.',
  }),
  source: SourceSchema,
})

export const CurrentTypesSchema = z.object({
  canonical: z.object({
    type: canonicalType.nullable().openapi({
      description: 'The object\'s canonical type, as `target.object_type` and `GET /objects/{identifier}` give it. '
        + 'Null when no source gives it a type Arcosmos maps: a SIMBAD candidate main type such as `Pl?` maps to '
        + 'none, unless one of the object\'s confirmed SIMBAD types maps to what it is a candidate for.',
      example: 'star',
    }),
    source: orNull(SourceSchema).openapi({
      description: 'The catalog that set it, and that catalog\'s active release. Null with the type. When it is '
        + '`simbad`, the type is derived from SIMBAD\'s main type: the first `simbad_main` entry\'s `canonical_type`, '
        + 'or for a candidate main type, the canonical type of what it is a candidate for (`candidate_for`), which '
        + 'one of the object\'s confirmed types shares (`GET /types` explains).',
    }),
  }).openapi({ description: 'Arcosmos\'s type for the object.' }),
  simbad_main: z.array(SimbadMainTypeSchema).openapi({
    description: 'SIMBAD\'s main type for the object (its `basic.otype`), one per SIMBAD record: one entry, or '
      + 'none when SIMBAD doesn\'t list the object. Should Arcosmos find two of SIMBAD\'s objects to be one, each '
      + 'record\'s main type is listed, most confident match first.',
  }),
}).openapi('CurrentTypes', { description: 'The types the object carries now, for context.' })

export const ClassificationsResponseSchema = z.object({
  data: z.array(ClassificationSchema),
  metadata: z.object({ ...targetMetadata, current_types: CurrentTypesSchema }).openapi('ClassificationsMetadata'),
}).openapi('ClassificationsResponse')

// --- Types ----------------------------------------------------------------------------

const typesMetadata = {
  api_version: z.literal('v1'),
  generated_at: z.iso.datetime(),
  catalogs: z.array(CatalogSchema),
}

export const TypesResponseSchema = z.object({
  data: z.object({
    canonical_types: z.array(CanonicalTypeSchema).openapi({ description: 'Arcosmos\'s canonical types.' }),
    simbad_types: z.array(SimbadTypeSchema).openapi({
      description: 'SIMBAD\'s types, in hierarchy order: each type is followed by its candidate type, then by the '
        + 'types below it, siblings by code (in byte order, so upper case first). `?` (unknown) comes first and '
        + '`var` (variable) last, as SIMBAD leaves both out of its hierarchy.',
    }),
  }),
  metadata: z.object(typesMetadata).openapi('TypesMetadata'),
}).openapi('TypesResponse')

export const TypeResponseSchema = z.object({
  data: SimbadTypeDetailSchema,
  metadata: z.object(typesMetadata).openapi('TypeMetadata'),
}).openapi('TypeResponse')

export type SimbadType = z.infer<typeof SimbadTypeSchema>
export type SimbadTypeRef = z.infer<typeof SimbadTypeRefSchema>
export type Classification = z.infer<typeof ClassificationSchema>
export type ClassificationOrigin = z.infer<typeof ClassificationOriginSchema>
export type CurrentTypes = z.infer<typeof CurrentTypesSchema>
