// Cone search: the objects within an angle of a position, nearest first.
//
//   GET /sky/cone                    around ICRS coordinates
//   GET /objects/{identifier}/cone   around an object's position
//
// Positions are found by NESTED HEALPix pixel at order 10 from two sources: SIMBAD's own
// pixel (simbad.basic.hpx, indexed), and sky_index_fallback for the positions SIMBAD's
// index misses (db/migrations/0008). The cone is covered by pixels, a superset of it; each
// candidate is then kept only if its own position lies within the radius. A pixel is
// always paired with the position it was computed from, so the filter reads the position
// the index was built on.
import { z } from '@hono/zod-openapi'
import type { Fragment } from 'postgres'
import type { Sql } from '../db.ts'
import { discPixels, mergeRanges, queryOrder } from '../gaia/healpix.ts'
import { ApiError, bibcodeReference } from './envelope.ts'
import { degreesParam } from './nearby.ts'
import { DR4_EPOCH, GAIA_DR3, GAIA_DR4, gaiaDr4SourceOfObjectId, gaiaSourceOfObjectId } from './gaia-objects.ts'
import { catalogInfo, objectSummary } from './objects.ts'
import { gaia } from './gaia-sources.ts'
import { ANGLE, parseQuantity } from './quantities.ts'
import { apiRoute, cursorParam } from './router.ts'
import {
  AmbiguousSchema, CatalogSchema, ErrorEllipseSchema, IdentifierSchema, InvalidRequestSchema, UnknownIdentifierSchema,
  ObjectSummarySchema, PageSchema, ReferenceSchema, SourceSchema, json, commonErrors, targetMetadata,
} from './schemas.ts'

/** The order of SIMBAD's basic.hpx, which the fallback pixels match. */
const ORDER = 10
const MAX_RADIUS_DEG = 1
const MAX_LIMIT = 1000
const LIMIT_MESSAGE = `limit must be a whole number from 1 to ${MAX_LIMIT}.`
const RADIUS_MESSAGE = `radius must be an angle (a number and arcsec, arcmin or deg), more than 0 and at most ${MAX_RADIUS_DEG} deg.`
export const RA_MESSAGE = 'ra must be a number of degrees from 0 up to (not including) 360.'
export const DEC_MESSAGE = 'dec must be a number of degrees from -90 to 90.'

function orNull<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.null()])
}

// --- Schemas ----------------------------------------------------------------------------

export const ConePositionSchema = z.object({
  ra: z.number(),
  dec: z.number(),
  unit: z.literal('deg'),
  frame: z.string().nullable().openapi({ example: 'ICRS' }),
  epoch: z.number().nullable().openapi({
    description: 'The epoch of the position, as a Julian year. SIMBAD positions are at J2000; no proper motion '
      + 'is applied to any position.',
    example: 2000,
  }),
  uncertainty: orNull(ErrorEllipseSchema).openapi({ description: 'The published error ellipse, in mas, when there is one.' }),
  quality: z.string().nullable().openapi({ description: 'SIMBAD\'s position quality, A (best) to E.', example: 'A' }),
  reference: orNull(ReferenceSchema).openapi({ description: 'The paper the position comes from.' }),
}).openapi('ConePosition', { description: 'The position an object was matched on, as its catalog publishes it.' })

const ConeMatchSchema = z.object({
  object: ObjectSummarySchema,
  separation: z.object({
    value: z.number().openapi({ example: 12.3 }),
    unit: z.literal('arcsec'),
  }).openapi({
    description: 'Derived: the great-circle angle from the center to `position`. No uncertainty is given; '
      + '`position.uncertainty` is the position\'s own.',
  }),
  position: ConePositionSchema,
  source: SourceSchema,
}).openapi('ConeMatch', { description: 'An object within the cone, with the position it was matched on.' })

export const RadiusEchoSchema = z.object({
  value: z.number().openapi({ example: 30 }),
  unit: z.enum(['arcsec', 'arcmin', 'deg']).openapi({ example: 'arcsec' }),
  deg: z.number().openapi({ description: 'The radius in degrees.', example: 0.008333 }),
})

export const SkyConeResponseSchema = z.object({
  data: z.array(ConeMatchSchema),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    center: z.object({ ra: z.number(), dec: z.number(), unit: z.literal('deg'), frame: z.literal('ICRS') }),
    query: z.object({ radius: RadiusEchoSchema }),
    page: PageSchema,
    catalogs: z.array(CatalogSchema),
  }).openapi('SkyConeMetadata'),
}).openapi('SkyConeResponse')

export const ObjectConeResponseSchema = z.object({
  data: z.array(ConeMatchSchema),
  metadata: z.object({
    ...targetMetadata,
    center: z.object({
      ra: z.number(),
      dec: z.number(),
      unit: z.literal('deg'),
      frame: z.string().nullable(),
      epoch: z.number().nullable(),
      source: SourceSchema,
    }).openapi({
      description: 'The position the cone is drawn on: the target\'s SIMBAD position (J2000), the same kind as almost '
        + 'every position searched, or the target\'s own position when SIMBAD has none.',
    }),
    query: z.object({ radius: RadiusEchoSchema }),
    page: PageSchema,
  }).openapi('ObjectConeMetadata'),
}).openapi('ObjectConeResponse')

const NoPositionSchema = z.object({
  error: z.object({ code: z.literal('no_position'), message: z.string() }),
}).openapi('NoPositionError')

// --- Routes ---------------------------------------------------------------------------

const NOTES =
  '**What it searches.** Every object with a position: SIMBAD\'s 22 million (by SIMBAD\'s own HEALPix '
  + 'index, plus pixels Arcosmos computes for the 18,400 SIMBAD objects that lack one) and the few hundred '
  + 'objects known only from other hosted catalogs. Gaia\'s sources aren\'t, unless an object stands for one: '
  + '`GET /catalogs/gaia-dr3/cone` searches all 1.8 billion of them.\n\n'
  + '**Positions are as published,** at their catalog\'s epoch (J2000 for SIMBAD), with no proper motion '
  + 'applied. A fast-moving nearby star can lie outside a small cone drawn around where it is today; '
  + '`POST /sky/match` moves SIMBAD positions to another epoch before measuring. Many '
  + 'positions are approximate (SIMBAD quality C to E, errors of arcseconds or more), so check '
  + '`position.uncertainty` and `position.quality` before trusting a match at the edge of a small cone.\n\n'
  + '**Order.** Nearest first by `separation`, then by position. Each entry is one position, so an object '
  + 'is listed once unless two of its catalog records place it.'

const radiusParam = z.string()
  .regex(ANGLE.pattern, RADIUS_MESSAGE)
  .refine((text) => {
    const radius = parseQuantity(ANGLE, text)
    return radius === null || (radius.canonical > 0 && radius.canonical <= MAX_RADIUS_DEG)
  }, RADIUS_MESSAGE)
  .openapi({
    description: `The cone's radius: a number and \`arcsec\`, \`arcmin\` or \`deg\`. At most ${MAX_RADIUS_DEG} deg.`,
    example: '30 arcsec',
  })

const pageParams = {
  limit: z.coerce.number<string>({ error: LIMIT_MESSAGE }).int(LIMIT_MESSAGE).min(1, LIMIT_MESSAGE)
    .max(MAX_LIMIT, LIMIT_MESSAGE).default(100)
    .openapi({ description: 'Objects per page.' }),
  cursor: cursorParam(),
}

export const skyConeRoute = apiRoute({
  method: 'get',
  path: '/sky/cone',
  operationId: 'searchCone',
  tags: ['Spatial'],
  summary: 'List objects within an angle of a position',
  description: 'Returns the objects whose position lies within `radius` of ICRS coordinates, nearest first. '
    + `Coordinates are decimal degrees, as in VO Cone Search.\n\n${NOTES}`,
  request: {
    query: z.object({
      ra: degreesParam(RA_MESSAGE, z.number().min(0, RA_MESSAGE).lt(360, RA_MESSAGE))
        .openapi({ description: 'Right ascension, ICRS, in decimal degrees: 0 up to 360.', example: '10.684708' }),
      dec: degreesParam(DEC_MESSAGE, z.number().min(-90, DEC_MESSAGE).max(90, DEC_MESSAGE))
        .openapi({ description: 'Declination, ICRS, in decimal degrees: -90 to 90.', example: '41.26875' }),
      radius: radiusParam,
      ...pageParams,
    }),
  },
  responses: {
    200: json(SkyConeResponseSchema, 'The objects in the cone, nearest first, possibly none.'),
    400: json(InvalidRequestSchema, 'A parameter is missing or invalid.'),
    ...commonErrors,
  },
})

export const objectConeRoute = apiRoute({
  method: 'get',
  path: '/objects/{identifier}/cone',
  operationId: 'listObjectsAround',
  tags: ['Spatial'],
  summary: 'List objects within an angle of an object',
  description: 'Resolves the identifier as `GET /objects/{identifier}` does, and returns the other objects whose '
    + 'position lies within `radius` of it, nearest first. The target itself is left out. The cone is drawn on '
    + 'the target\'s SIMBAD position (J2000) when it has one, so center and results share an epoch; '
    + '`metadata.center` says which position was used.\n\n'
    + NOTES,
  request: {
    params: z.object({
      identifier: IdentifierSchema.openapi({ description: 'The center: a name, designation or object id.', example: 'M 31' }),
    }),
    query: z.object({ radius: radiusParam, ...pageParams }),
  },
  responses: {
    200: json(ObjectConeResponseSchema, 'The objects in the cone, nearest first, possibly none.'),
    300: json(AmbiguousSchema, 'The identifier names several objects equally well. `details.candidates` lists them.'),
    400: json(InvalidRequestSchema, 'A parameter is missing or invalid.'),
    404: json(UnknownIdentifierSchema, 'No object is known by the identifier.'),
    422: json(NoPositionSchema, 'The object has no position to search around.'),
    ...commonErrors,
  },
})

// --- Search ---------------------------------------------------------------------------

export type ConeMatch = z.infer<typeof ConeMatchSchema>

interface ConeQuery {
  radius: string
  limit: number
  cursor?: string
}

interface Center {
  ra: number
  dec: number
  /** Left out of the results: the object a cone around an object is drawn on. */
  exclude: string | null
}

interface HitRow {
  key: string
  sep_deg: number
  ra: number
  dec: number
  catalog: string
  release: string | null
  simbad_oid: string | null
  coo_err_maj: number | null
  coo_err_min: number | null
  coo_err_angle: number | null
  coo_qual: string | null
  coo_bibcode: string | null
  coord_frame: string | null
  coord_epoch: number | null
  object_id: string | null
  canonical_name: string | null
  object_type: string | null
}

/** Inclusive ranges of order-10 pixels covering a cone (a superset of it). */
export function coneRanges(ra: number, dec: number, radiusDeg: number): [bigint, bigint][] {
  // A coarser order for a large cone keeps the pixel list short; each of its pixels is a
  // contiguous run of order-10 pixels in the NESTED scheme.
  const order = Math.min(ORDER, queryOrder(radiusDeg))
  const shift = BigInt(2 * (ORDER - order))
  return mergeRanges(discPixels(order, ra, dec, radiusDeg).map((pixel): [bigint, bigint] => {
    const start = BigInt(pixel) << shift
    return [start, start + (1n << shift) - 1n]
  }))
}

/** The great-circle separation in degrees between a position and the center (haversine). */
function separation(sql: Sql, raCol: Fragment, decCol: Fragment, center: Center) {
  return sql`degrees(2 * asin(least(1, sqrt(
    power(sin(radians(${decCol} - ${center.dec}::float8) / 2), 2)
    + cos(radians(${decCol})) * cos(radians(${center.dec}::float8))
      * power(sin(radians(${raCol} - ${center.ra}::float8) / 2), 2)))))`
}

async function coneSearch(sql: Sql, center: Center, query: ConeQuery) {
  const radius = parseQuantity(ANGLE, query.radius)
  if (!radius) throw invalidQuery('radius', RADIUS_MESSAGE) // validated already
  const radiusDeg = radius.canonical
  const centerKey = `${center.ra}:${center.dec}`
  const after = query.cursor ? decodeCursor(query.cursor, centerKey, radiusDeg, center.exclude) : null

  const ranges = JSON.stringify(coneRanges(center.ra, center.dec, radiusDeg).map(([lo, hi]) => [String(lo), String(hi)]))
  const simbadSep = separation(sql, sql`b.ra`, sql`b.dec`, center)
  const fallbackSep = separation(sql, sql`f.ra_deg`, sql`f.dec_deg`, center)
  const hits = sql`
    rg as (
      select (e->>0)::bigint as lo, (e->>1)::bigint as hi
      from json_array_elements(${ranges}::text::json) e
    ),
    hits as (
      select 's:' || b.oid as key, b.oid as simbad_oid, null::uuid as own_object, b.ra, b.dec,
             'simbad' as catalog, b.catalog_release_id as release_id, s.sep_deg
      from rg
      -- One index range scan per pixel range. OFFSET 0 keeps the planner from flattening
      -- this and scanning the whole table with the separation test instead (it can't tell
      -- from the range list how few rows the index would return).
      cross join lateral (
        select b.oid, b.ra, b.dec, b.catalog_release_id
        from simbad.basic b
        where b.hpx between rg.lo and rg.hi
        offset 0
      ) b
      cross join lateral (select ${simbadSep} as sep_deg) s
      where s.sep_deg <= ${radiusDeg}::float8
        ${center.exclude ? sql`and not exists (
          select 1 from object_catalog_records r
          where r.object_id = ${center.exclude} and r.catalog_id = 'simbad' and r.record_key = b.oid::text)` : sql``}
      union all
      select case when f.simbad_oid is null then 'o:' || f.object_id else 's:' || f.simbad_oid end,
             f.simbad_oid, case when f.simbad_oid is null then f.object_id end, f.ra_deg, f.dec_deg,
             f.position_catalog_id, f.position_release_id, s.sep_deg
      from rg
      cross join lateral (
        select f.object_id, f.simbad_oid, f.ra_deg, f.dec_deg, f.position_catalog_id, f.position_release_id
        from sky_index_fallback f
        where f.hpx between rg.lo and rg.hi
        offset 0
      ) f
      cross join lateral (select ${fallbackSep} as sep_deg) s
      where s.sep_deg <= ${radiusDeg}::float8
        ${center.exclude ? sql`and f.object_id <> ${center.exclude}` : sql``}
    )`

  const [rows, [{ total }]] = await Promise.all([
    sql<HitRow[]>`
      with ${hits},
      page as (
        select * from hits
        ${after ? sql`where sep_deg > ${after[0]}::float8
                  or (sep_deg = ${after[0]}::float8 and key collate "C" > ${after[1]})` : sql``}
        order by sep_deg, key collate "C"
        limit ${query.limit + 1}
      )
      select p.key, p.sep_deg, p.ra, p.dec, p.catalog, rel.release_identifier as release,
             p.simbad_oid::text as simbad_oid, b.coo_err_maj, b.coo_err_min, b.coo_err_angle,
             b.coo_qual, b.coo_bibcode, o.coord_frame, o.coord_epoch,
             o.id as object_id, o.canonical_name, o.object_type
      from page p
      left join catalog_releases rel on rel.id = p.release_id
      left join simbad.basic b on b.oid = p.simbad_oid
      left join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = p.simbad_oid::text
      left join astronomical_objects m on m.id = coalesce(r.object_id, p.own_object)
      left join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
      order by p.sep_deg, p.key collate "C"`,
    sql<{ total: number }[]>`with ${hits} select count(*)::int as total from hits`,
  ])

  const more = rows.length > query.limit
  const page = more ? rows.slice(0, query.limit) : rows
  const last = page.at(-1)
  const nextCursor = more && last
    ? encodeCursor({ center: centerKey, radius_deg: radiusDeg, exclude: center.exclude, after: [last.sep_deg, last.key] })
    : null

  // Every SIMBAD object has an Arcosmos object; a missing one means identity sync hasn't run
  // since the SIMBAD harvest, and the position is skipped rather than shown unlinked.
  const data: ConeMatch[] = page.flatMap((row) => {
    if (!row.object_id || !row.canonical_name) return []
    const simbad = row.simbad_oid !== null
    const ellipse = simbad && (row.coo_err_maj !== null || row.coo_err_min !== null)
    return [{
      object: { id: row.object_id, canonical_name: row.canonical_name, object_type: row.object_type },
      separation: { value: row.sep_deg * 3600, unit: 'arcsec' as const },
      position: {
        ra: row.ra,
        dec: row.dec,
        unit: 'deg' as const,
        frame: simbad ? 'ICRS' : row.coord_frame,
        epoch: simbad ? 2000 : row.coord_epoch,
        uncertainty: ellipse
          ? { kind: 'error_ellipse' as const, major: row.coo_err_maj, minor: row.coo_err_min, angle_deg: row.coo_err_angle, unit: 'mas' }
          : null,
        quality: simbad ? row.coo_qual : null,
        reference: (simbad && bibcodeReference(row.coo_bibcode)) || null,
      },
      source: { catalog: row.catalog, release: row.release, ...(row.simbad_oid !== null && { record: row.simbad_oid }) },
    }]
  })

  return {
    data,
    radius: { value: radius.value, unit: radius.unit as 'arcsec' | 'arcmin' | 'deg', deg: radiusDeg },
    page: { limit: query.limit, total, next_cursor: nextCursor },
    catalogs: page.map((r) => r.catalog),
  }
}

/** GET /sky/cone. */
export async function searchSkyCone(sql: Sql, query: ConeQuery & { ra: number; dec: number }) {
  const result = await coneSearch(sql, { ra: query.ra, dec: query.dec, exclude: null }, query)
  return {
    data: result.data,
    metadata: {
      center: { ra: query.ra, dec: query.dec, unit: 'deg' as const, frame: 'ICRS' as const },
      query: { radius: result.radius },
      page: result.page,
    },
    catalogs: result.catalogs,
  }
}

interface CenterRow {
  ra_deg: number
  dec_deg: number
  coord_frame: string | null
  coord_epoch: number | null
  position_catalog_id: string
  release: string | null
  record: string | null
}

/**
 * The center a Gaia source with no stored object gives: its Gaia position, at J2016 for
 * DR3 and J2017.5 for DR4.
 */
async function gaiaCenter(sql: Sql, targetId: string): Promise<CenterRow | null> {
  const dr4Source = gaiaDr4SourceOfObjectId(targetId)
  const sourceId = dr4Source ?? gaiaSourceOfObjectId(targetId)
  if (sourceId === null) return null
  const row = dr4Source !== null ? await gaia().dr4(sourceId) : await gaia().dr3(sourceId)
  if (!row || typeof row.ra !== 'number' || typeof row.dec !== 'number') return null
  const catalogId = dr4Source !== null ? GAIA_DR4 : GAIA_DR3
  const [catalog] = await catalogInfo(sql, [catalogId])
  return {
    ra_deg: row.ra, dec_deg: row.dec, coord_frame: 'ICRS', coord_epoch: dr4Source !== null ? DR4_EPOCH : 2016,
    position_catalog_id: catalogId, release: catalog?.release ?? null, record: String(sourceId),
  }
}

/**
 * GET /objects/{identifier}/cone, after the identifier is resolved. The cone is drawn on
 * the target's SIMBAD position when it has one: nearly every position searched is
 * SIMBAD's, at J2000, and a center at another epoch would shift by the target's proper
 * motion (Proxima's CNS5 position, at 2016, sits 62 arcsec from its J2000 one). Without
 * one, the target's own position is the center.
 */
export async function searchObjectCone(sql: Sql, targetId: string, query: ConeQuery) {
  const [target, [stored]] = await Promise.all([
    objectSummary(sql, targetId),
    sql<CenterRow[]>`
      select * from (
        select b.ra as ra_deg, b.dec as dec_deg, 'ICRS' as coord_frame, 2000::float8 as coord_epoch,
               'simbad' as position_catalog_id, rel.release_identifier as release, b.oid::text as record, 0 as rank
        from object_catalog_records r
        join simbad.basic b on b.oid = case when r.catalog_id = 'simbad' then r.record_key::bigint end
        left join catalog_releases rel on rel.id = b.catalog_release_id
        where r.object_id = ${targetId} and r.catalog_id = 'simbad' and b.ra is not null and b.dec is not null
        union all
        select o.ra_deg, o.dec_deg, o.coord_frame, o.coord_epoch, o.position_catalog_id,
               rel.release_identifier, null, 1
        from astronomical_objects o
        left join catalog_releases rel on rel.id = o.position_release_id
        where o.id = ${targetId} and o.ra_deg is not null and o.dec_deg is not null
          and o.position_catalog_id is not null
      ) c
      order by rank, record
      limit 1`,
  ])
  const position = stored ?? await gaiaCenter(sql, targetId)
  if (!position) {
    throw new ApiError(422, 'no_position', `${target.canonical_name} has no position to search around.`)
  }
  const result = await coneSearch(sql, { ra: position.ra_deg, dec: position.dec_deg, exclude: targetId }, query)
  return {
    target,
    data: result.data,
    metadata: {
      center: {
        ra: position.ra_deg,
        dec: position.dec_deg,
        unit: 'deg' as const,
        frame: position.coord_frame,
        epoch: position.coord_epoch,
        source: {
          catalog: position.position_catalog_id,
          release: position.release,
          ...(position.record !== null && { record: position.record }),
        },
      },
      query: { radius: result.radius },
      page: result.page,
    },
    catalogs: [...result.catalogs, position.position_catalog_id],
  }
}

// --- Cursors ------------------------------------------------------------------------------

/** Where the next page starts, for one cone: center, radius, the excluded object. */
interface Cursor {
  center: string
  radius_deg: number
  exclude: string | null
  after: [separation: number, key: string]
}

function invalidQuery(path: string, message: string) {
  return new ApiError(400, 'invalid_request', message, { target: 'query', issues: [{ path, message }] })
}

function encodeCursor(cursor: Cursor): string {
  return btoa(JSON.stringify(cursor)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decodeCursor(text: string, center: string, radiusDeg: number, exclude: string | null): Cursor['after'] {
  let cursor: Cursor
  try {
    cursor = JSON.parse(atob(text.replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    throw invalidQuery('cursor', 'The cursor is not one this API issued.')
  }
  const [sep, key] = Array.isArray(cursor?.after) ? cursor.after : []
  // Checked to the column types, so an edited cursor is a 400 rather than a SQL error.
  if (typeof sep !== 'number' || !Number.isFinite(sep) || sep < 0
      || typeof key !== 'string' || !/^(s:\d{1,19}|o:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.test(key)) {
    throw invalidQuery('cursor', 'The cursor is not one this API issued.')
  }
  if (cursor.center !== center || cursor.radius_deg !== radiusDeg || cursor.exclude !== exclude) {
    throw invalidQuery('cursor', 'The cursor belongs to a different search. Repeat the same parameters.')
  }
  return [sep, key]
}

