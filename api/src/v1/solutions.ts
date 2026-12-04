// GET /api/v1/objects/:identifier/solutions
//
// Every published parameter set for a planet or host star, not only the one the NASA
// Exoplanet Archive picks for its composite table. A planet's sets come from the archive's
// Planetary Systems table (nea.ps, one row per planet per paper), a star's from its
// Stellar Hosts table (nea.stellarhosts, one row per star per paper). Values from
// different papers are different measurements; none is averaged or preferred here, apart
// from flagging the archive's own default.
import { z } from '@hono/zod-openapi'
import { apiRoute } from './router.ts'
import type { Sql } from '../db.ts'
import { columnsOf, measurementsFrom, reference, type RecordTable, type Row } from './measurements.ts'
import { openEnum } from './open-enums.ts'
import {
  AmbiguousSchema, IdentifierSchema, InvalidRequestSchema, MeasurementSchema, UnknownIdentifierSchema, ReferenceSchema,
  json, commonErrors, targetMetadata, type Measurement,
} from './schemas.ts'

const ARCHIVE_ID = 'nasa-exoplanet-archive'

function orNull<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.null()])
}

const SolutionSchema = z.object({
  kind: openEnum(['planet', 'star']).openapi({
    description: '`planet`: a planet\'s orbital and physical parameters from one paper. `star`: a host star\'s '
      + 'parameters from one paper.',
  }),
  name: z.string().openapi({ description: 'The planet or star, as the archive names it.', example: 'Proxima Cen b' }),
  reference: orNull(ReferenceSchema).openapi({ description: 'The paper the parameter set comes from.' }),
  default: z.boolean().nullable().openapi({
    description: 'Whether the archive uses this set as the planet\'s default. Null for star sets, which the '
      + 'archive doesn\'t rank.',
  }),
  published: z.string().nullable().openapi({ description: 'Publication month, as the archive gives it.', example: '2025-08' }),
  measurements: z.array(MeasurementSchema).openapi({
    description: 'The values this paper reports. Each measurement\'s `reference` is the paper; a star set\'s '
      + 'distance has its own reference. `source` names the catalog and release but no `record`: the '
      + 'archive\'s per-paper rows have no published key, so a set is identified by `name` and `reference`. '
      + '(`/catalogs/nasa-exoplanet-archive/records/{name}` is the composite row, which holds the values '
      + '`GET /objects/{identifier}` shows, not these.)',
  }),
}).openapi('Solution', { description: 'One published parameter set.' })

export const SolutionsResponseSchema = z.object({
  data: z.array(SolutionSchema),
  metadata: z.object(targetMetadata).openapi('SolutionsMetadata'),
}).openapi('SolutionsResponse')

export const listSolutionsRoute = apiRoute({
  method: 'get',
  path: '/objects/{identifier}/solutions',
  operationId: 'listSolutions',
  tags: ['Objects'],
  summary: 'List every published parameter set',
  description:
    'Resolves the identifier as `GET /objects/{identifier}` does, and returns every parameter set the NASA '
    + 'Exoplanet Archive records for it, one per paper. `GET /objects/{identifier}` shows the composite '
    + 'values the archive picks; this shows all of them, so they can be compared.\n\n'
    + 'Planet sets come first, the archive\'s default first and then newest first. Star sets follow in the '
    + 'archive\'s order. An object the archive doesn\'t list returns an empty list. Each value is exactly as '
    + 'the paper reports it; values from different papers are not interchangeable.',
  request: {
    params: z.object({
      identifier: IdentifierSchema.openapi({ example: 'Proxima Cen b' }),
    }),
  },
  responses: {
    200: json(SolutionsResponseSchema, 'The parameter sets, possibly none.'),
    300: json(AmbiguousSchema, 'The identifier names several objects equally well. `details.candidates` lists them.'),
    400: json(InvalidRequestSchema, 'The identifier is blank, longer than 200 characters, or has control characters.'),
    404: json(UnknownIdentifierSchema, 'No object is known by the identifier.'),
    ...commonErrors,
  },
})

type QuantitySpec = RecordTable['quantities'][number]

/** A Planetary Systems or Stellar Hosts column, with its errors, limit flag and the row's paper. */
function column(quantity: string, value: string, unit: string | null, refColumn: string,
                more: Partial<QuantitySpec> = {}): QuantitySpec {
  return {
    quantity, value, unit,
    uncertainty: { kind: 'asymmetric', plus: `${value}err1`, minus: `${value}err2` },
    limit: `${value}lim`,
    reference: { column: refColumn, format: 'html_link' },
    ...more,
  }
}

const PLANET_SETS: RecordTable = {
  table: 'nea.ps',
  key: 'pl_name',
  extra: ['pl_name', 'pl_refname', 'default_flag', 'pl_pubdate'],
  quantities: [
    column('orbital_period', 'pl_orbper', 'd', 'pl_refname'),
    column('semi_major_axis', 'pl_orbsmax', 'AU', 'pl_refname'),
    column('eccentricity', 'pl_orbeccen', null, 'pl_refname'),
    column('inclination', 'pl_orbincl', 'deg', 'pl_refname'),
    column('radius', 'pl_rade', 'R_earth', 'pl_refname'),
    column('mass', 'pl_bmasse', 'M_earth', 'pl_refname',
           { basis: 'pl_bmassprov', when: { column: 'pl_bmassprov', notIn: ['Msini'] } }),
    column('minimum_mass', 'pl_bmasse', 'M_earth', 'pl_refname',
           { basis: 'pl_bmassprov', when: { column: 'pl_bmassprov', in: ['Msini'] } }),
    column('equilibrium_temperature', 'pl_eqt', 'K', 'pl_refname'),
    column('insolation_flux', 'pl_insol', 'S_earth', 'pl_refname'),
  ],
}

const STAR_SETS: RecordTable = {
  table: 'nea.stellarhosts',
  key: 'hostname',
  extra: ['hostname', 'st_refname'],
  quantities: [
    column('effective_temperature', 'st_teff', 'K', 'st_refname'),
    column('radius', 'st_rad', 'R_sun', 'st_refname'),
    column('mass', 'st_mass', 'M_sun', 'st_refname'),
    column('metallicity', 'st_met', 'dex', 'st_refname', { basis: 'st_metratio' }),
    column('log_luminosity', 'st_lum', 'log10(L_sun)', 'st_refname'),
    column('log_surface_gravity', 'st_logg', 'log10(cm/s^2)', 'st_refname'),
    column('age', 'st_age', 'Gyr', 'st_refname'),
    column('radial_velocity', 'st_radv', 'km/s', 'st_refname'),
    // The table has no limit flag for distances.
    column('distance', 'sy_dist', 'pc', 'sy_refname', { limit: undefined }),
    { quantity: 'spectral_type', value: 'st_spectype', unit: null,
      reference: { column: 'st_refname', format: 'html_link' } },
  ],
}

/** The tables of published parameter sets, so tests can check them all. */
export const SOLUTION_TABLES: readonly RecordTable[] = [PLANET_SETS, STAR_SETS]

export type Solution = z.infer<typeof SolutionSchema>

export async function loadSolutions(sql: Sql, objectId: string) {
  const records = await sql<{ record_key: string }[]>`
    select record_key from object_catalog_records
    where object_id = ${objectId} and catalog_id = ${ARCHIVE_ID}
    order by record_key`
  const planets = records.flatMap((r) => (r.record_key.startsWith('planet:') ? [r.record_key.slice(7)] : []))
  const hosts = records.flatMap((r) => (r.record_key.startsWith('host:') ? [r.record_key.slice(5)] : []))
  if (planets.length === 0 && hosts.length === 0) return { data: [] as Solution[], catalogs: [] }

  const release = sql<{ release: string | null }[]>`
    select release_identifier as release from catalog_releases where catalog_id = ${ARCHIVE_ID} and status = 'active'`
  const [planetRows, starRows, [active]] = await Promise.all([
    planets.length === 0 ? [] : sql<Row[]>`
      select ${sql(columnsOf(PLANET_SETS))} from nea.ps
      where pl_name in ${sql(planets)}
      order by pl_name, default_flag desc, pl_pubdate desc nulls last, source_row`,
    hosts.length === 0 ? [] : sql<Row[]>`
      select ${sql(columnsOf(STAR_SETS))} from nea.stellarhosts
      where hostname in ${sql(hosts)}
      order by hostname, source_row`,
    release,
  ])

  const set = (kind: Solution['kind'], spec: RecordTable, row: Row, name: string, extra: Pick<Solution, 'default' | 'published'>): Solution => {
    // No record key: see the measurements description above.
    const source = { catalog: ARCHIVE_ID, release: active?.release ?? null }
    const measurements: Measurement[] = measurementsFrom(spec, row, source)
    const paper = reference(row, { column: kind === 'planet' ? 'pl_refname' : 'st_refname', format: 'html_link' })
    return { kind, name, reference: paper ?? null, ...extra, measurements }
  }
  const data: Solution[] = [
    ...planetRows.map((row) => set('planet', PLANET_SETS, row, String(row.pl_name), {
      default: row.default_flag === 1 || row.default_flag === '1',
      published: typeof row.pl_pubdate === 'string' ? row.pl_pubdate : null,
    })),
    ...starRows.map((row) => set('star', STAR_SETS, row, String(row.hostname), { default: null, published: null })),
  ]
  return { data, catalogs: [ARCHIVE_ID] }
}
