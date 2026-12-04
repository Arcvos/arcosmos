// GET /api/v1/catalogs/{id}/cone: the rows of a catalog hosted as tiles within an angle of a
// position, each as published. So far Gaia DR3.
//
// A cone over Gaia can hold hundreds of thousands of sources (319,000 in 30 arcmin of the
// Galactic plane), more than a Worker can sort by distance on every page. So rows come in
// the tiles' own order, along the sky (GaiaCatalog.coneScan), and a page ends at `limit` rows
// or once it has read MAX_GROUPS_PER_PAGE row groups, whichever comes first. A page can hold
// fewer rows than the limit, even none, and still have a next one: only a null
// `next_cursor` ends the cone.
//
// GET /sky/cone stays the search over named objects (cone.ts). This one returns a catalog's
// rows, as GET /catalogs/{id}/records/{key} returns one.
import { z } from '@hono/zod-openapi'
import type { DecodedArray } from 'hyparquet'
import type { Sql } from '../db.ts'
import { ConeCursorError, type ConePosition } from '../gaia/catalog.ts'
import { activeColumns, catalogIdParam, publicColumn } from './catalogs.ts'
import { DEC_MESSAGE, RA_MESSAGE, RadiusEchoSchema } from './cone.ts'
import { ApiError } from './envelope.ts'
import { GAIA_DR3, gaiaRecord, gaiaSummary } from './gaia-objects.ts'
import { gaia } from './gaia-sources.ts'
import { degreesParam, invalidQuery } from './nearby.ts'
import { catalogInfo } from './objects.ts'
import {
  ANGLE, MAGNITUDE, PARALLAX, echoQuantity, parseQuantity, quantityEchoSchema, quantityParam, unitList,
  type Dimension, type Quantity,
} from './quantities.ts'
import { apiRoute, createRouter, cursorParam } from './router.ts'
import {
  CatalogSchema, InvalidRequestSchema, NotFoundSchema, ObjectSummarySchema, SourceSchema, commonErrors,
  json, type ObjectSummary,
} from './schemas.ts'

export const MAX_RADIUS_DEG = 1
export const DEFAULT_LIMIT = 100
export const MAX_LIMIT = 1000
/**
 * The most row groups a page reads: about 20 MB. A group holds 25,000 sources, and reading
 * and decoding one takes 0.1 to 0.3 s in a Worker.
 */
export const MAX_GROUPS_PER_PAGE = 8

/** The catalogs a cone can search, read from tiles. */
const TILED = new Set([GAIA_DR3])

const RADIUS_MESSAGE = `radius must be an angle (a number and arcsec, arcmin or deg), more than 0 and at most ${MAX_RADIUS_DEG} deg.`
const LIMIT_MESSAGE = `limit must be a whole number from 1 to ${MAX_LIMIT}.`
const POE_MESSAGE = 'parallax_over_error_min must be a plain number, zero or more, such as "10".'
const CURSOR_MESSAGE = 'cursor is not a cursor this cone search gave. Start again without one.'

// --- Schemas ----------------------------------------------------------------------------

const ValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()])

const ConeRowSchema = z.object({
  object: ObjectSummarySchema,
  separation: z.object({
    value: z.number().openapi({ example: 3.2 }),
    unit: z.literal('arcsec'),
  }).openapi({
    description: 'Derived: the great-circle angle from the center to the row\'s `ra` and `dec`, as published '
      + '(Gaia DR3\'s are at epoch J2016).',
  }),
  source: SourceSchema,
  values: z.record(z.string(), ValueSchema).openapi({
    description: 'Every column of the row, as published, by name: the values `GET /catalogs/{id}/records/{key}` '
      + 'gives. `metadata.columns` documents each. 64-bit integers are strings.',
    example: { source_id: '5853498713190525696', ra: 217.39232147200883, parallax: 768.0665391873573 },
  }),
}).openapi('CatalogConeRow', { description: 'One row of the catalog within the cone.' })

const ColumnDocSchema = z.object({
  name: z.string().openapi({ example: 'parallax' }),
  unit: z.string().nullable().openapi({ example: 'mas' }),
  description: z.string().nullable().openapi({ example: 'Parallax' }),
}).openapi('CatalogConeColumn')

const magnitudeEcho = quantityEchoSchema(MAGNITUDE)
const parallaxEcho = quantityEchoSchema(PARALLAX)

export const CatalogConeResponseSchema = z.object({
  data: z.array(ConeRowSchema),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    center: z.object({ ra: z.number(), dec: z.number(), unit: z.literal('deg'), frame: z.literal('ICRS') }),
    query: z.object({
      radius: RadiusEchoSchema,
      g_mag_min: magnitudeEcho.nullable(),
      g_mag_max: magnitudeEcho.nullable(),
      parallax_min: parallaxEcho.nullable(),
      parallax_max: parallaxEcho.nullable(),
      parallax_over_error_min: z.number().nullable(),
    }),
    columns: z.array(ColumnDocSchema).openapi({ description: 'The columns of `values`, in the catalog\'s order.' }),
    page: z.object({
      limit: z.number().int(),
      next_cursor: z.string().nullable().openapi({
        description: 'Pass as `cursor` for the next page. Null once the cone has no more rows; a page with fewer '
          + 'rows than `limit`, even none, can still have one.',
      }),
    }).openapi('CatalogConePage'),
    catalogs: z.array(CatalogSchema).openapi({
      description: 'The catalog searched, and those that name the objects its rows link to.',
    }),
  }).openapi('CatalogConeMetadata'),
}).openapi('CatalogConeResponse')

type ConeRow = z.infer<typeof ConeRowSchema>

// --- Route --------------------------------------------------------------------------------

function bound(name: string, dim: Dimension, example: string, description: string) {
  const units = dim === MAGNITUDE ? 'a number, which may be negative, and the unit `mag`' : `a number and a unit: ${unitList(dim, true)}`
  return quantityParam(name, dim, example).openapi({ description: `${description} Written as ${units}.` })
}

const DESCRIPTION = [
  'Lists the rows of a catalog hosted as tiles that lie within `radius` of a position, each with every column as '
    + 'published, its separation from the center, and the object it links to. So far the catalog is `gaia-dr3`: all '
    + '1.8 billion Gaia DR3 sources. For named objects of every kind, use `GET /sky/cone`.',
  '**Order and pages.** A cone can hold hundreds of thousands of sources (about 319,000 in 30 arcmin of the '
    + 'Galactic plane), so rows come in the order the tiles hold them, along the sky, not by distance; each gives '
    + '`separation`, so sort a small cone yourself. A page ends at `limit` rows, or once it has read '
    + `${MAX_GROUPS_PER_PAGE} blocks of 25,000 sources, whichever comes first. So a page can hold fewer rows than `
    + '`limit`, even none, and still have a `next_cursor`: follow it until it is null.',
  '**Filters.** `g_mag_min`, `g_mag_max`, `parallax_min`, `parallax_max` and `parallax_over_error_min` keep only '
    + 'the rows that pass every bound given. A row with no value for a bound\'s column fails it. A filter cuts what '
    + 'a page returns, not what it reads: a cone with few matching rows still takes its pages to read. A parallax '
    + 'cut is also the way to search in 3D past the 100 pc of `GET /sky/nearby`: `parallax_min=1 mas` keeps the '
    + 'sources within about 1 kpc.',
  '**Objects.** A source that a stored object\'s identifiers name (`Gaia DR3 <source_id>`, from SIMBAD or another '
    + 'hosted catalog) links to that object. Every other source is an object of its own, with an id computed from '
    + 'its source id; `GET /objects/{id}` may lead from it to the Gaia DR4 source it probably is.',
  '**Positions** are as published, at Gaia DR3\'s epoch (J2016), with no proper motion applied.',
].join('\n\n')

export const catalogConeRoute = apiRoute({
  method: 'get',
  path: '/catalogs/{id}/cone',
  operationId: 'catalogCone',
  tags: ['Spatial'],
  summary: 'Search a catalog\'s rows by position',
  description: DESCRIPTION,
  request: {
    params: z.object({
      id: catalogIdParam.openapi({ description: 'The catalog: so far only `gaia-dr3`.', example: 'gaia-dr3' }),
    }),
    query: z.object({
      ra: degreesParam(RA_MESSAGE, z.number().min(0, RA_MESSAGE).lt(360, RA_MESSAGE))
        .openapi({ description: 'Right ascension of the center, ICRS decimal degrees.', example: '217.4293' }),
      dec: degreesParam(DEC_MESSAGE, z.number().min(-90, DEC_MESSAGE).max(90, DEC_MESSAGE))
        .openapi({ description: 'Declination of the center, ICRS decimal degrees.', example: '-62.6795' }),
      radius: z.string()
        .regex(ANGLE.pattern, RADIUS_MESSAGE)
        .refine((text) => {
          const radius = parseQuantity(ANGLE, text)
          return radius === null || (radius.canonical > 0 && radius.canonical <= MAX_RADIUS_DEG)
        }, RADIUS_MESSAGE)
        .openapi({
          description: `The cone's radius: a number and \`arcsec\`, \`arcmin\` or \`deg\`, at most ${MAX_RADIUS_DEG} deg.`,
          example: '2 arcmin',
        }),
      g_mag_min: bound('g_mag_min', MAGNITUDE, '10 mag',
        'Lower bound on G (`phot_g_mean_mag`): leaves out the sources brighter than it.'),
      g_mag_max: bound('g_mag_max', MAGNITUDE, '15 mag',
        'Upper bound on G: leaves out the sources fainter than it.'),
      parallax_min: bound('parallax_min', PARALLAX, '1 mas',
        'Lower bound on `parallax`: `1 mas` keeps the sources nearer than about 1 kpc. A parallax is noisy, and '
        + 'can be negative; pair it with `parallax_over_error_min`.'),
      parallax_max: bound('parallax_max', PARALLAX, '10 mas', 'Upper bound on `parallax`.'),
      parallax_over_error_min: z.string()
        .max(64, POE_MESSAGE)
        .regex(/^\s*(\d+(\.\d*)?|\.\d+)\s*$/, POE_MESSAGE)
        .transform(Number)
        .optional()
        .openapi({
          description: 'Only sources whose parallax is at least this many times its error (`parallax / '
            + 'parallax_error`), a plain number. `5` keeps parallaxes known to 20%.',
          example: '5',
        }),
      limit: z.coerce.number<string>({ error: LIMIT_MESSAGE }).int(LIMIT_MESSAGE).min(1, LIMIT_MESSAGE)
        .max(MAX_LIMIT, LIMIT_MESSAGE).default(DEFAULT_LIMIT).openapi({
          description: `The most rows a page holds, at most ${MAX_LIMIT}. ${DEFAULT_LIMIT} when left out.`,
        }),
      cursor: cursorParam(),
    }),
  },
  responses: {
    200: json(CatalogConeResponseSchema, 'A page of the rows within the cone, in the tiles\' order.'),
    400: json(InvalidRequestSchema, 'A parameter is missing or out of range, or the cursor is not this search\'s.'),
    404: json(NotFoundSchema, 'No hosted catalog has the id, or it has no cone search.'),
    ...commonErrors,
  },
})

// --- Search -------------------------------------------------------------------------------

type Query = z.infer<typeof catalogConeRoute.request.query>

interface Bounds { min: Quantity | null; max: Quantity | null }

function parseBounds(dim: Dimension, name: string, min?: string, max?: string): Bounds {
  const parse = (text: string | undefined) => (text === undefined ? null : parseQuantity(dim, text))
  const bounds = { min: parse(min), max: parse(max) }
  if (bounds.min && bounds.max && bounds.min.canonical > bounds.max.canonical) {
    throw invalidQuery(`${name}_min`, `${name}_min must not be greater than ${name}_max.`)
  }
  return bounds
}

const within = (value: number, b: Bounds) =>
  (b.min === null || value >= b.min.canonical) && (b.max === null || value <= b.max.canonical)

/** The filter a cone scan applies to the rows inside the cone, or undefined when none is given. */
export function coneFilter(g: Bounds, parallax: Bounds, poeMin: number | null) {
  const needG = g.min !== null || g.max !== null
  const needParallax = parallax.min !== null || parallax.max !== null || poeMin !== null
  if (!needG && !needParallax) return undefined
  const columns = [
    ...(needG ? ['phot_g_mean_mag'] : []),
    ...(needParallax ? ['parallax'] : []),
    ...(poeMin !== null ? ['parallax_error'] : []),
  ]
  const number = (values: Record<string, DecodedArray>, column: string, i: number) => {
    const v = values[column][i]
    return typeof v === 'number' && Number.isFinite(v) ? v : null
  }
  return {
    columns,
    keep(values: Record<string, DecodedArray>, i: number) {
      if (needG) {
        const gMag = number(values, 'phot_g_mean_mag', i)
        if (gMag === null || !within(gMag, g)) return false
      }
      if (needParallax) {
        const plx = number(values, 'parallax', i)
        if (plx === null || !within(plx, parallax)) return false
        if (poeMin !== null) {
          const error = number(values, 'parallax_error', i)
          if (error === null || error <= 0 || plx / error < poeMin) return false
        }
      }
      return true
    },
  }
}

/** What a cursor carries: the search it belongs to, and where its next page starts. */
interface Cursor { search: string; at: ConePosition }

function encodeCursor(cursor: Cursor): string {
  return btoa(JSON.stringify(cursor)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function decodeCursor(text: string, search: string): ConePosition {
  try {
    const cursor = JSON.parse(atob(text.replaceAll('-', '+').replaceAll('_', '/'))) as Cursor
    const { tile, group, row } = cursor.at
    if (cursor.search === search && typeof tile === 'string' && Number.isInteger(group) && group >= 0
        && Number.isInteger(row) && row >= 0) {
      return { tile, group, row }
    }
  } catch { /* fall through */ }
  throw invalidQuery('cursor', CURSOR_MESSAGE)
}

/**
 * The stored objects that Gaia DR3 sources link to, by source id: those whose identifiers,
 * SIMBAD's or a hosted catalog's, include `Gaia DR3 <source id>`. SIMBAD's first, then the
 * most confident. One query for a page.
 */
async function storedObjects(sql: Sql, sourceIds: string[]) {
  const found = new Map<string, ObjectSummary & { catalog: string }>()
  if (sourceIds.length === 0) return found
  const rows = await sql<(ObjectSummary & { source_id: string; catalog: string })[]>`
    with keys as (
      select s as source_id, normalize_identifier('Gaia DR3 ' || s) as key
      from unnest(${sourceIds}::text[]) s
    ),
    named as (
      select k.source_id, r.object_id, 'simbad'::text as catalog, 1.0::real as confidence, 0 as rank
      from keys k
      join simbad.ident i on i.normalized = k.key
      join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = i.oidref::text
      union all
      select k.source_id, oi.object_id, oi.source_catalog_id, oi.confidence, 1
      from keys k
      join object_identifiers oi on oi.normalized = k.key
    )
    select distinct on (n.source_id) n.source_id, n.catalog, o.id, o.canonical_name, o.object_type
    from named n
    join astronomical_objects a on a.id = n.object_id
    join astronomical_objects o on o.id = coalesce(a.merged_into, a.id)
    order by n.source_id, n.rank, n.confidence desc, o.id`
  for (const { source_id, ...object } of rows) found.set(source_id, object)
  return found
}

export async function searchCatalogCone(sql: Sql, id: string, query: Query) {
  const [catalog] = await catalogInfo(sql, [id])
  if (!catalog) throw new ApiError(404, 'not_found', `No hosted catalog has id "${id}". GET /catalogs lists them.`)
  if (!TILED.has(id)) {
    throw new ApiError(404, 'not_found', `${catalog.name} has no cone search: so far only gaia-dr3 has one. `
      + 'GET /sky/cone searches named objects by position.')
  }

  const radius = parseQuantity(ANGLE, query.radius)!  // validated already
  const g = parseBounds(MAGNITUDE, 'g_mag', query.g_mag_min, query.g_mag_max)
  const parallax = parseBounds(PARALLAX, 'parallax', query.parallax_min, query.parallax_max)
  const poeMin = query.parallax_over_error_min ?? null
  // The search a cursor belongs to: everything but the limit, which may change between pages.
  const search = JSON.stringify([id, query.ra, query.dec, radius.canonical, g.min?.canonical, g.max?.canonical,
    parallax.min?.canonical, parallax.max?.canonical, poeMin])
  const after = query.cursor ? decodeCursor(query.cursor, search) : null

  let scan
  try {
    scan = await gaia().dr3Cone({
      ra: query.ra, dec: query.dec, radiusDeg: radius.canonical, limit: query.limit,
      maxGroups: MAX_GROUPS_PER_PAGE, after, filter: coneFilter(g, parallax, poeMin),
    })
  } catch (error) {
    if (error instanceof ConeCursorError) throw invalidQuery('cursor', CURSOR_MESSAGE)
    throw error
  }
  if (!scan) throw new ApiError(503, 'unavailable', `${catalog.name} cannot be read right now. Try again shortly.`)

  const documented = (await activeColumns(sql, id)).filter(publicColumn)
  const names = documented.length ? documented.map((c) => c.column_name) : Object.keys(scan.rows[0]?.row ?? {})
  const sourceIds = scan.rows.map(({ row }) => String(row.source_id))
  const stored = await storedObjects(sql, sourceIds)

  const data: ConeRow[] = scan.rows.map(({ row, separationDeg }, i) => {
    const record = gaiaRecord(row)
    const link = stored.get(sourceIds[i])
    return {
      object: link
        ? { id: link.id, canonical_name: link.canonical_name, object_type: link.object_type }
        : gaiaSummary(BigInt(sourceIds[i])),
      separation: { value: separationDeg * 3600, unit: 'arcsec' },
      source: { catalog: id, release: catalog.release, record: sourceIds[i] },
      values: Object.fromEntries(names.map((name) => [name, record[name] ?? null])),
    }
  })

  const echo = (dim: Dimension, q: Quantity | null) => (q ? echoQuantity(dim, q) : null)
  return {
    data,
    metadata: {
      center: { ra: query.ra, dec: query.dec, unit: 'deg' as const, frame: 'ICRS' as const },
      query: {
        radius: { value: radius.value, unit: radius.unit as 'arcsec' | 'arcmin' | 'deg', deg: radius.canonical },
        g_mag_min: echo(MAGNITUDE, g.min) as z.infer<typeof magnitudeEcho> | null,
        g_mag_max: echo(MAGNITUDE, g.max) as z.infer<typeof magnitudeEcho> | null,
        parallax_min: echo(PARALLAX, parallax.min) as z.infer<typeof parallaxEcho> | null,
        parallax_max: echo(PARALLAX, parallax.max) as z.infer<typeof parallaxEcho> | null,
        parallax_over_error_min: poeMin,
      },
      columns: names.map((name) => {
        const doc = documented.find((c) => c.column_name === name)
        return { name, unit: doc?.unit ?? null, description: doc?.description ?? null }
      }),
      page: { limit: query.limit, next_cursor: scan.next ? encodeCursor({ search, at: scan.next }) : null },
      catalogs: [id, ...new Set([...stored.values()].map((s) => s.catalog))],
    },
  }
}

export const catalogCone = createRouter()
  .openapi(catalogConeRoute, async (c) => {
    const sql = c.var.db()
    const { id } = c.req.valid('param')
    const result = await searchCatalogCone(sql, id, c.req.valid('query'))
    return c.json({
      data: result.data,
      metadata: {
        api_version: 'v1' as const,
        generated_at: new Date().toISOString(),
        ...result.metadata,
        catalogs: await catalogInfo(sql, result.metadata.catalogs),
      },
    }, 200)
  })
