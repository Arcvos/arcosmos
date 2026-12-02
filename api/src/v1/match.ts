// POST /api/v1/sky/match: cross-match a list of positions against every object with one.
//
// For each position, the objects within a radius of it, nearest first, as the cone search
// finds them (cone.ts): SIMBAD's pixels and the fallback pixels, then an exact test. One
// SQL statement serves the whole batch.
//
// Epochs. SIMBAD publishes its positions at J2000, and a position may be from another epoch
// (Gaia DR3's is J2016). Each SIMBAD position is moved by its proper motion to the
// position's epoch before the exact test, linearly in RA* and Dec. To find a star that has
// moved into the radius, the pixel search reaches FAST_MOVER_MAS_YR further per year
// between the epochs, and the stars faster than that are searched in sky_fast_movers
// (db/migrations/0021), each with a reach of its own.
//
// Like POST /objects/resolve, every position gets its own status, so one bad position
// doesn't fail the batch, and a batch costs one request per 10 positions.
import { z } from '@hono/zod-openapi'
import type { Fragment } from 'postgres'
import type { Sql } from '../db.ts'
import { ConePositionSchema, DEC_MESSAGE, RA_MESSAGE, RadiusEchoSchema, coneRanges } from './cone.ts'
import { bibcodeReference } from './envelope.ts'
import { catalogInfo } from './objects.ts'
import { ANGLE, parseQuantity } from './quantities.ts'
import { IDENTIFIERS_PER_REQUEST, batchCost } from './quota.ts'
import { apiRoute, createRouter } from './router.ts'
import {
  CatalogSchema, InvalidRequestSchema, ObjectSummarySchema, SourceSchema, UnsupportedMediaTypeSchema, commonErrors,
  json, orNull,
} from './schemas.ts'

export const MAX_POSITIONS = 100
export const MAX_RADIUS_ARCSEC = 60
export const DEFAULT_LIMIT = 5
export const MAX_LIMIT = 50
/** The epoch of SIMBAD's positions, and of a position that names none. */
export const SIMBAD_EPOCH = 2000
export const MIN_EPOCH = 1900
export const MAX_EPOCH = 2100
/**
 * The proper motion the pixel search allows for, in mas/yr. Faster objects are found in
 * sky_fast_movers, which holds every SIMBAD object at least this fast (migration 0021).
 */
export const FAST_MOVER_MAS_YR = 500

const MAS_PER_DEG = 3_600_000
const RADIUS_MESSAGE = `radius must be an angle (a number and arcsec, arcmin or deg), more than 0 and at most ${MAX_RADIUS_ARCSEC} arcsec.`
const EPOCH_MESSAGE = `epoch must be a Julian year from ${MIN_EPOCH} to ${MAX_EPOCH}.`

// --- Schemas ----------------------------------------------------------------------------

const PositionInputSchema = z.object({
  ra: z.number().openapi({ description: 'ICRS right ascension, decimal degrees from 0 up to 360.', example: 269.4486 }),
  dec: z.number().openapi({ description: 'ICRS declination, decimal degrees from -90 to 90.', example: 4.7394 }),
  epoch: z.number().optional().openapi({
    description: `The epoch of the position, as a Julian year (2016 for Gaia DR3). ${SIMBAD_EPOCH} when left out.`,
    example: 2016,
  }),
}).openapi('MatchPosition', { description: 'A position to match.' })

const radiusSchema = z.string()
  .regex(ANGLE.pattern, RADIUS_MESSAGE)
  .refine((text) => {
    const radius = parseQuantity(ANGLE, text)
    return radius === null || (radius.canonical > 0 && radius.canonical * 3600 <= MAX_RADIUS_ARCSEC)
  }, RADIUS_MESSAGE)
  .openapi({
    description: `How far from each position to look: a number and \`arcsec\`, \`arcmin\` or \`deg\`, at most `
      + `${MAX_RADIUS_ARCSEC} arcsec.`,
    example: '2 arcsec',
  })

const MatchRequestSchema = z.object({
  positions: z.array(PositionInputSchema)
    .min(1, 'Send at least one position.')
    .max(MAX_POSITIONS, `Send at most ${MAX_POSITIONS} positions.`),
  radius: radiusSchema,
  limit: z.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT).openapi({
    description: `How many objects to give for each position, nearest first, at most ${MAX_LIMIT}. `
      + `${DEFAULT_LIMIT} when left out. \`total\` counts them all.`,
  }),
}).openapi('MatchRequest')

const QueryEchoSchema = z.object({
  ra: z.number(),
  dec: z.number(),
  epoch: z.number().openapi({ description: `The epoch used: as sent, or ${SIMBAD_EPOCH}.` }),
}).openapi('MatchQuery', { description: 'The position as sent.' })

const MovedPositionSchema = z.object({
  ra: z.number(),
  dec: z.number(),
  unit: z.literal('deg'),
  frame: z.literal('ICRS'),
  epoch: z.number().openapi({ description: 'The epoch it was moved to: the position\'s.', example: 2016 }),
  proper_motion: z.object({
    ra: z.number().openapi({ description: 'mu_alpha* = mu_alpha cos(dec), as SIMBAD publishes it.' }),
    dec: z.number(),
    unit: z.literal('mas/yr'),
  }),
  uncertainty: z.number().nullable().openapi({
    description: 'One sigma, in mas: the position\'s larger error and its proper motion\'s larger error times the '
      + 'years moved, added in quadrature. Null when SIMBAD gives either error.',
  }),
}).openapi('MovedPosition', {
  description: 'Derived: `position` moved by SIMBAD\'s proper motion to the epoch of the position matched, '
    + 'linearly in RA* and Dec, ignoring parallax and radial velocity. The separation is measured from here.',
})

const PositionMatchSchema = z.object({
  object: ObjectSummarySchema,
  separation: z.object({
    value: z.number().openapi({ example: 0.4 }),
    unit: z.literal('arcsec'),
  }).openapi({
    description: 'Derived: the great-circle angle from the position sent to the object, at the position\'s epoch: '
      + 'from `moved` when the object was moved, else from `position`.',
  }),
  position: ConePositionSchema,
  moved: orNull(MovedPositionSchema).openapi({
    description: 'Where proper motion takes the object by the position\'s epoch. Null when the epochs agree, or '
      + 'the object has no proper motion.',
  }),
  source: SourceSchema,
}).openapi('PositionMatch', { description: 'An object within the radius of a position.' })

const MatchedEntrySchema = z.object({
  query: QueryEchoSchema,
  status: z.literal('matched'),
  total: z.number().int().openapi({ description: 'How many objects lie within the radius, `limit` or not.' }),
  matches: z.array(PositionMatchSchema).openapi({ description: 'The nearest of them, nearest first.' }),
}).openapi('MatchedPosition')

const UnmatchedEntrySchema = z.object({
  query: QueryEchoSchema,
  status: z.literal('unmatched'),
}).openapi('UnmatchedPosition', { description: 'No object lies within the radius.' })

const InvalidEntrySchema = z.object({
  query: QueryEchoSchema,
  status: z.literal('invalid'),
  message: z.string().openapi({ example: DEC_MESSAGE }),
}).openapi('InvalidPosition')

const MatchEntrySchema = z.discriminatedUnion('status', [MatchedEntrySchema, UnmatchedEntrySchema, InvalidEntrySchema])
  .openapi('MatchEntry', { description: 'What one position matched.' })

export const MatchResponseSchema = z.object({
  data: z.array(MatchEntrySchema).openapi({ description: 'One entry per position sent, in the same order.' }),
  metadata: z.object({
    api_version: z.literal('v1'),
    generated_at: z.iso.datetime(),
    query: z.object({ radius: RadiusEchoSchema, limit: z.number().int() }),
    counts: z.object({ matched: z.number().int(), unmatched: z.number().int(), invalid: z.number().int() }),
    catalogs: z.array(CatalogSchema).openapi({ description: 'The catalogs the matched positions come from.' }),
  }).openapi('MatchMetadata'),
}).openapi('MatchResponse')

export type MatchEntry = z.infer<typeof MatchEntrySchema>
type PositionMatch = z.infer<typeof PositionMatchSchema>

const DESCRIPTION =
  `Matches up to ${MAX_POSITIONS} positions at once against every object with a position, as the cone search `
  + 'does: SIMBAD\'s 22 million and the few hundred objects known only from other hosted catalogs. Gaia sources '
  + 'are not included yet. For each position it gives the objects within `radius`, nearest first, up to `limit`, '
  + 'with how many there are in all.\n\n'
  + '**Epochs.** SIMBAD\'s positions are at J2000. Give each position its own `epoch` (2016 for Gaia DR3), and '
  + 'every SIMBAD object is moved by its proper motion to that epoch before it is measured, so a fast-moving star '
  + 'still matches where it is now. `moved` says where it was moved to; `position` stays as published.\n\n'
  + '**Statuses.** Each position gets its own, in the order sent: `matched`, `unmatched` (nothing within the '
  + 'radius), or `invalid` (a coordinate or epoch out of range), so one bad position doesn\'t fail the batch.\n\n'
  + '**Judging a match.** The nearest object isn\'t always the right one. Compare `separation` with '
  + '`position.uncertainty` and `position.quality`, and look at `total`: several objects within a small radius '
  + 'mean a crowded field or a multiple system (a star\'s planets share its position in SIMBAD).\n\n'
  + `**Cost.** A request counts as one per ${IDENTIFIERS_PER_REQUEST} positions, rounded up, as `
  + '`POST /objects/resolve` does.'

export const matchRoute = apiRoute({
  method: 'post',
  path: '/sky/match',
  operationId: 'matchPositions',
  tags: ['Spatial'],
  summary: 'Cross-match positions',
  description: DESCRIPTION,
  request: {
    body: { required: true, content: { 'application/json': { schema: MatchRequestSchema } } },
  },
  responses: {
    200: json(MatchResponseSchema, 'One entry per position, in the order sent.'),
    400: json(InvalidRequestSchema, `The body isn't 1 to ${MAX_POSITIONS} positions with a radius of at most `
      + `${MAX_RADIUS_ARCSEC} arcsec.`),
    415: json(UnsupportedMediaTypeSchema, 'The body is not sent as JSON.'),
    ...commonErrors,
  },
})

// --- Matching --------------------------------------------------------------------------

type PositionInput = z.infer<typeof PositionInputSchema>

/** Why a position can't be matched, or null. */
export function positionProblem(p: PositionInput): string | null {
  if (!(p.ra >= 0 && p.ra < 360)) return RA_MESSAGE
  if (!(p.dec >= -90 && p.dec <= 90)) return DEC_MESSAGE
  if (p.epoch !== undefined && !(p.epoch >= MIN_EPOCH && p.epoch <= MAX_EPOCH)) return EPOCH_MESSAGE
  return null
}

/** How far the pixel search reaches, in degrees: the radius, and how far an object slower than FAST_MOVER_MAS_YR can move. */
export function pixelReachDeg(radiusDeg: number, epoch: number): number {
  return radiusDeg + (FAST_MOVER_MAS_YR * Math.abs(epoch - SIMBAD_EPOCH)) / MAS_PER_DEG
}

/** The great-circle angle in degrees between two positions (haversine), all four in degrees. */
function separation(sql: Sql, ra: Fragment, dec: Fragment, ra0: Fragment, dec0: Fragment) {
  return sql`degrees(2 * asin(least(1, sqrt(
    power(sin(radians(${dec} - ${dec0}) / 2), 2)
    + cos(radians(${dec})) * cos(radians(${dec0})) * power(sin(radians(${ra} - ${ra0}) / 2), 2)))))`
}

interface MatchRow {
  i: number
  key: string
  sep_deg: number
  total: number
  ra: number
  dec: number
  ra_t: number | null
  dec_t: number | null
  dt: number
  pmra: number | null
  pmdec: number | null
  pm_err_maj: number | null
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

interface Valid { i: number; ra: number; dec: number; epoch: number }

async function search(sql: Sql, positions: Valid[], radiusDeg: number, limit: number): Promise<MatchRow[]> {
  if (positions.length === 0) return []
  const q = JSON.stringify(positions.map((p) => [p.i, p.ra, p.dec, p.epoch - SIMBAD_EPOCH]))
  const ranges = JSON.stringify(positions.flatMap((p) =>
    coneRanges(p.ra, p.dec, pixelReachDeg(radiusDeg, p.epoch)).map(([lo, hi]) => [p.i, String(lo), String(hi)])))
  const moving = positions.some((p) => p.epoch !== SIMBAD_EPOCH)
  // Where each candidate is at the position's epoch: moved by its proper motion when it has
  // one and the epochs differ, else as published.
  const raAt = sql`coalesce(mv.ra_t, c.ra)`
  const decAt = sql`coalesce(mv.dec_t, c.dec)`
  return sql<MatchRow[]>`
    with q as (
      select (e->>0)::int as i, (e->>1)::float8 as ra, (e->>2)::float8 as dec, (e->>3)::float8 as dt
      from json_array_elements(${q}::text::json) e
    ),
    rg as (
      select (e->>0)::int as i, (e->>1)::bigint as lo, (e->>2)::bigint as hi
      from json_array_elements(${ranges}::text::json) e
    ),
    found as (
      select rg.i, 's:' || b.oid as key, b.oid as simbad_oid, null::uuid as own_object, b.ra, b.dec,
             'simbad'::text as catalog, b.catalog_release_id as release_id
      from rg
      -- One index range scan per pixel range; OFFSET 0 keeps the planner from flattening it
      -- into a scan of the whole table (cone.ts).
      cross join lateral (
        select b.oid, b.ra, b.dec, b.catalog_release_id
        from simbad.basic b
        where b.hpx between rg.lo and rg.hi
        offset 0
      ) b
      union all
      select rg.i, case when f.simbad_oid is null then 'o:' || f.object_id else 's:' || f.simbad_oid end,
             f.simbad_oid, case when f.simbad_oid is null then f.object_id end, f.ra_deg, f.dec_deg,
             f.position_catalog_id, f.position_release_id
      from rg
      cross join lateral (
        select f.object_id, f.simbad_oid, f.ra_deg, f.dec_deg, f.position_catalog_id, f.position_release_id
        from sky_index_fallback f
        where f.hpx between rg.lo and rg.hi
        offset 0
      ) f
      ${moving ? sql`
      union all
      -- The fast movers, for positions at another epoch, each within reach of how far it moves.
      select q.i, 's:' || m.simbad_oid, m.simbad_oid, null, m.ra, m.dec, 'simbad', null
      from q
      join sky_fast_movers m
        on q.dt <> 0
       and abs(m.dec - q.dec) <= ${radiusDeg}::float8 + m.pm * abs(q.dt) / ${MAS_PER_DEG}::float8` : sql``}
    ),
    candidates as (
      select distinct on (i, key) * from found order by i, key
    ),
    measured as (
      select c.i, c.key, c.simbad_oid, c.own_object, c.ra, c.dec, c.catalog,
             coalesce(c.release_id, b.catalog_release_id) as release_id,
             b.pmra, b.pmdec, b.pm_err_maj, q.dt, mv.ra_t, mv.dec_t, s.sep_deg
      from candidates c
      join q using (i)
      left join simbad.basic b on b.oid = c.simbad_oid
      cross join lateral (
        select
          case when q.dt <> 0 and b.pmra is not null and b.pmdec is not null
            then c.ra + b.pmra * q.dt / (${MAS_PER_DEG}::float8 * greatest(cos(radians(c.dec)), 1e-9)) end as ra_t,
          case when q.dt <> 0 and b.pmra is not null and b.pmdec is not null
            then c.dec + b.pmdec * q.dt / ${MAS_PER_DEG}::float8 end as dec_t
      ) mv
      cross join lateral (select ${separation(sql, raAt, decAt, sql`q.ra`, sql`q.dec`)} as sep_deg) s
      where s.sep_deg <= ${radiusDeg}::float8
    ),
    ranked as (
      select *, row_number() over (partition by i order by sep_deg, key collate "C") as rank,
             count(*) over (partition by i) as total
      from measured
    )
    select r.i, r.key, r.sep_deg, r.total::int as total, r.ra, r.dec, r.ra_t, r.dec_t, r.dt,
           r.pmra, r.pmdec, r.pm_err_maj, r.catalog, rel.release_identifier as release,
           r.simbad_oid::text as simbad_oid, b.coo_err_maj, b.coo_err_min, b.coo_err_angle, b.coo_qual,
           b.coo_bibcode, o.coord_frame, o.coord_epoch, o.id as object_id, o.canonical_name, o.object_type
    from ranked r
    left join catalog_releases rel on rel.id = r.release_id
    left join simbad.basic b on b.oid = r.simbad_oid
    left join object_catalog_records ocr on ocr.catalog_id = 'simbad' and ocr.record_key = r.simbad_oid::text
    left join astronomical_objects m on m.id = coalesce(ocr.object_id, r.own_object)
    left join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
    where r.rank <= ${limit}
    order by r.i, r.rank`
}

/** One row as a match. Null for a SIMBAD object identity sync hasn't linked yet, as the cone search skips it. */
function toMatch(row: MatchRow, epoch: number): PositionMatch | null {
  if (!row.object_id || !row.canonical_name) return null
  const simbad = row.simbad_oid !== null
  const ellipse = simbad && (row.coo_err_maj !== null || row.coo_err_min !== null)
  const moved = row.ra_t !== null && row.dec_t !== null && row.pmra !== null && row.pmdec !== null
  return {
    object: { id: row.object_id, canonical_name: row.canonical_name, object_type: row.object_type },
    separation: { value: row.sep_deg * 3600, unit: 'arcsec' },
    position: {
      ra: row.ra,
      dec: row.dec,
      unit: 'deg',
      frame: simbad ? 'ICRS' : row.coord_frame,
      epoch: simbad ? SIMBAD_EPOCH : row.coord_epoch,
      uncertainty: ellipse
        ? { kind: 'error_ellipse', major: row.coo_err_maj, minor: row.coo_err_min, angle_deg: row.coo_err_angle, unit: 'mas' }
        : null,
      quality: simbad ? row.coo_qual : null,
      reference: (simbad && bibcodeReference(row.coo_bibcode)) || null,
    },
    moved: moved
      ? {
          ra: ((row.ra_t! % 360) + 360) % 360,
          dec: row.dec_t!,
          unit: 'deg',
          frame: 'ICRS',
          epoch,
          proper_motion: { ra: row.pmra!, dec: row.pmdec!, unit: 'mas/yr' },
          uncertainty: row.coo_err_maj !== null && row.pm_err_maj !== null
            ? Math.hypot(row.coo_err_maj, row.pm_err_maj * Math.abs(row.dt))
            : null,
        }
      : null,
    source: { catalog: row.catalog, release: row.release, ...(row.simbad_oid !== null && { record: row.simbad_oid }) },
  }
}

export async function matchPositions(sql: Sql, body: z.infer<typeof MatchRequestSchema>) {
  const radius = parseQuantity(ANGLE, body.radius)!  // validated already
  const radiusDeg = radius.canonical
  const checked = body.positions.map((p, i) => ({
    i, query: { ra: p.ra, dec: p.dec, epoch: p.epoch ?? SIMBAD_EPOCH }, problem: positionProblem(p),
  }))
  const rows = await search(sql, checked.filter((c) => c.problem === null).map((c) => ({ i: c.i, ...c.query })),
    radiusDeg, body.limit)

  const byPosition = new Map<number, MatchRow[]>()
  for (const row of rows) byPosition.set(row.i, [...(byPosition.get(row.i) ?? []), row])

  const data: MatchEntry[] = checked.map(({ i, query, problem }) => {
    if (problem !== null) return { query, status: 'invalid', message: problem }
    const found = byPosition.get(i) ?? []
    const matches = found.flatMap((row) => toMatch(row, query.epoch) ?? [])
    return matches.length
      ? { query, status: 'matched', total: found[0].total, matches }
      : { query, status: 'unmatched' }
  })

  const counts = { matched: 0, unmatched: 0, invalid: 0 }
  for (const d of data) counts[d.status]++
  return {
    data,
    counts,
    radius: { value: radius.value, unit: radius.unit as 'arcsec' | 'arcmin' | 'deg', deg: radiusDeg },
    catalogs: data.flatMap((d) => (d.status === 'matched' ? d.matches.map((m) => m.source.catalog) : [])),
  }
}

export const match = createRouter()
  .openapi(matchRoute, async (c) => {
    const sql = c.var.db()
    const body = c.req.valid('json')
    c.set('requestCost', batchCost(body.positions.length))
    const result = await matchPositions(sql, body)
    return c.json({
      data: result.data,
      metadata: {
        api_version: 'v1' as const,
        generated_at: new Date().toISOString(),
        query: { radius: result.radius, limit: body.limit },
        counts: result.counts,
        catalogs: await catalogInfo(sql, result.catalogs),
      },
    }, 200)
  })
