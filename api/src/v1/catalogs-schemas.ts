// The shapes /api/v1/catalogs returns, as Zod schemas (see schemas.ts for the shared ones).
// catalogs.ts declares the routes that use them.
import { z } from '@hono/zod-openapi'
import { openEnum } from './open-enums.ts'
import { CatalogSchema, SourceSchema } from './schemas.ts'

/** The catalogs.hosting_tier values, as the API names them. */
export const HOSTING = { hosted: 'full', subset: 'subset', on_demand: 'on_demand' } as const

export const CatalogSummarySchema = CatalogSchema.extend({
  description: z.string().nullable().openapi({ description: 'What the catalog contains.' }),
  hosting: openEnum(['full', 'subset', 'on_demand']).openapi({
    description: 'How much of the catalog Arcosmos holds. `full`: every row of the release, so a record '
      + 'missing here is missing from the catalog. `subset`: part of it (some columns or rows); `tables` '
      + 'says which columns. `on_demand`: fetched from the publisher when a request needs it.',
    example: 'full',
  }),
}).openapi('CatalogSummary', {
  description: 'A hosted catalog. `release` is its active release, the one the API reads now; it is null '
    + 'while a catalog has none. `license` is null when the publisher states none.',
})

export const ReleaseRefSchema = z.object({
  catalog: z.string().openapi({ example: 'cns5' }),
  release: z.string().openapi({ example: '2026-11-11' }),
}).openapi('ReleaseRef', { description: 'A release of a catalog. `GET /catalogs/{catalog}` describes it.' })

export const ReleaseSchema = z.object({
  id: z.string().openapi({
    description: 'The value `source.release` carries. Catalogs without numbered releases are named by '
      + 'date: the day the data was retrieved, or for SIMBAD the date of the newest change the harvest '
      + 'holds. A release Arcosmos derives names the releases it was built from.',
    example: '2026-11-11',
  }),
  status: openEnum(['active', 'superseded', 'loading', 'failed']).openapi({
    description: '`active`: the release the API reads now (a catalog has at most one). `superseded`: '
      + 'served earlier and replaced by a newer release; values citing it came from that older data. '
      + '`loading`: being loaded, not served yet. `failed`: a load that failed and was never served.',
    example: 'active',
  }),
  retrieved_at: z.iso.datetime().nullable().openapi({
    description: 'When the data was retrieved from the publisher. Null for a release Arcosmos derives '
      + 'from other catalogs (see `derived_from`).',
  }),
  published_at: z.iso.datetime().nullable().openapi({
    description: 'When the publisher released this version; null when it does not say.',
  }),
  activated_at: z.iso.datetime().nullable().openapi({
    description: 'When the API started serving the release; null if it never did.',
  }),
  derived_from: z.array(ReleaseRefSchema).openapi({
    description: 'For a catalog Arcosmos builds from others, the releases this one was built from. '
      + 'Cite those catalogs. Empty for a release retrieved from its publisher.',
  }),
}).openapi('CatalogRelease', { description: 'One release of a catalog: a version of its data, loaded as a whole.' })

const COLUMN_NAME = { description: 'The column name, as the catalog publishes it.', example: 'Plx' }
const COLUMN_DESCRIPTION = {
  description: "The catalog's description of the column. Null when it publishes none.",
  example: 'Parallax (parallax)',
}
const COLUMN_UNIT = {
  description: 'The unit as the catalog writes it (`days`, `mas.yr-1`, `Earth Mass`). Measurements in '
    + 'other responses write units one way for every catalog (`d`, `mas/yr`, `M_earth`); the value '
    + 'is the same. Null for a dimensionless column or a label.',
  example: 'mas',
}

export const ColumnSchema = z.object({
  name: z.string().openapi(COLUMN_NAME),
  description: z.string().nullable().openapi(COLUMN_DESCRIPTION),
  unit: z.string().nullable().openapi(COLUMN_UNIT),
  ucd: z.string().nullable().openapi({
    description: 'The IVOA Unified Content Descriptor the catalog assigns, saying what kind of quantity '
      + 'the column holds. Null when it assigns none.',
    example: 'pos.parallax.trig',
  }),
  datatype: z.string().nullable().openapi({
    description: 'The type the catalog declares: a Fortran format for VizieR catalogs (`F9.3` is 9 '
      + 'characters with 3 decimals, `I4` an integer, `A6` text), a VOTable datatype for TAP services '
      + '(`double`, `int`, `char`). Null for a column Arcosmos computes.',
    example: 'F9.3',
  }),
  documented: z.boolean().openapi({
    description: 'False when the catalog serves the column but leaves it out of its published schema, '
      + 'so it has no description or unit.',
  }),
  limits: z.object({
    min: z.number().nullable(),
    max: z.number().nullable(),
  }).optional().openapi({
    description: 'The range of values the catalog declares for the column, in its unit. Set only when '
      + 'the catalog declares one.',
    example: { min: 0, max: 5930 },
  }),
}).openapi('CatalogColumn', { description: 'A column of a catalog table, documented as the catalog publishes it.' })

const TABLE_NAME = {
  description: "The table's name within the catalog: the publisher's own table name where it has "
    + 'several (`pscomppars`, `basic`).',
  example: 'pscomppars',
}

export const TableSchema = z.object({
  name: z.string().openapi(TABLE_NAME),
  rows: z.number().int().nullable().openapi({ description: 'How many rows the release holds.', example: 6464 }),
  columns: z.array(ColumnSchema).openapi({ description: "The table's columns, in the catalog's order." }),
}).openapi('CatalogTable')

export const CatalogDetailSchema = CatalogSummarySchema.extend({
  releases: z.array(ReleaseSchema).openapi({ description: 'Every release Arcosmos has loaded, newest first.' }),
  tables: z.array(TableSchema).openapi({
    description: 'The tables and columns of the active release; empty when there is none.',
  }),
}).openapi('CatalogDetail')

export const RowValueSchema = z.object({
  name: z.string().openapi(COLUMN_NAME),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).openapi({
    description: 'The value as stored, never converted. Null where the catalog leaves it empty. '
      + 'Integers too large for a float64 to hold exactly (64-bit ids) and exact decimals are strings.',
    example: 768.0665,
  }),
  unit: z.string().nullable().openapi(COLUMN_UNIT),
  description: z.string().nullable().openapi(COLUMN_DESCRIPTION),
}).openapi('RowValue', { description: 'One column of a record, with the unit and description the catalog gives it.' })

export const CatalogRowSchema = z.object({
  source: SourceSchema,
  table: z.string().openapi({
    ...TABLE_NAME,
    description: `${TABLE_NAME.description} \`GET /catalogs/{id}\` documents its columns in full.`,
  }),
  key_column: z.string().openapi({ description: 'The column the record key matched.', example: 'pl_name' }),
  columns: z.array(RowValueSchema).openapi({
    description: "Every column of the record, in the catalog's order, empty values included. For a record "
      + 'with several rows, its first row.',
  }),
  rows: z.array(z.array(RowValueSchema)).optional().openapi({
    description: 'Set for catalogs whose records span several rows: JMDC, where a record is a star with one '
      + "row per published measurement. Every row of the record, in the catalog's order, each written like "
      + '`columns`.',
  }),
}).openapi('CatalogRow', { description: 'One record of a catalog, exactly as the active release holds it.' })

const metadataFields = {
  api_version: z.literal('v1'),
  generated_at: z.iso.datetime(),
}

export const MetadataSchema = z.object(metadataFields).openapi('CatalogsMetadata')

export const CatalogsResponseSchema = z.object({
  data: z.array(CatalogSummarySchema),
  metadata: MetadataSchema,
}).openapi('CatalogsResponse')

export const CatalogResponseSchema = z.object({
  data: CatalogDetailSchema,
  metadata: MetadataSchema,
}).openapi('CatalogResponse')

export const CatalogRowResponseSchema = z.object({
  data: CatalogRowSchema,
  metadata: z.object({
    ...metadataFields,
    catalogs: z.array(CatalogSchema).openapi({ description: 'The catalog the record comes from, with its license and citation.' }),
  }).openapi('CatalogRowMetadata'),
}).openapi('CatalogRowResponse')

export type CatalogSummary = z.infer<typeof CatalogSummarySchema>
export type CatalogDetail = z.infer<typeof CatalogDetailSchema>
export type RowValue = z.infer<typeof RowValueSchema>
export type ReleaseStatus = z.infer<typeof ReleaseSchema>['status']
