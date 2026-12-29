// POST /api/v1/sky/match: cross-match a list of positions against every object with one.
//
// For each position, the objects within a radius of it, nearest first, as the cone search
// finds them (cone.ts): SIMBAD's pixels and the fallback pixels, then an exact test. One
// SQL statement serves the whole batch.
//
// Epochs. SIMBAD publishes its positions at J2000, and a position may be from another epoch
// (Gaia DR3's is J2016). Each SIMBAD object is moved to the position's epoch before the exact
// test, rigorously: by its proper motion, and its parallax and radial velocity where SIMBAD
// gives them, as Astropy's apply_space_motion moves a star (moveStar from
// @arcosmos/astronomy, ERFA's pmsafe). To find a star that has moved into the radius, the
// pixel search reaches FAST_MOVER_MAS_YR further per year between the epochs (with a margin,
// REACH_MARGIN), and the stars faster than that are searched in sky_fast_movers
// (db/migrations/0021), each with a reach of its own.
//
// At J2000 one SQL statement does everything. At another epoch the database can't move a
// star as ERFA does, so the work splits in two (searchMoving): the database keeps every
// candidate that could be within the radius once moved, the Worker moves them, measures,
// ranks and limits, and a second query reads the details of the matches kept.
//
// Like POST /objects/resolve, every position gets its own status, so one bad position
// doesn't fail the batch, and a batch costs one request per 10 positions.
import { type Time, moveStar, time } from '@arcosmos/astronomy'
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

// Not the shared SymmetricUncertainty: that is in its value's unit, and a position's is degrees.
const MovedPositionUncertaintySchema = z.object({
  kind: z.literal('symmetric'),
  value: z.number().openapi({ example: 8.2 }),
  unit: z.literal('mas'),
}).openapi('MovedPositionUncertainty', { description: 'A one-sigma error on the sky, in mas.' })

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
  uncertainty: orNull(MovedPositionUncertaintySchema).openapi({
    description: 'One sigma: the position\'s larger error and its proper motion\'s larger error times the '
      + 'years moved, added in quadrature. Null when SIMBAD lacks either error.',
  }),
}).openapi('MovedPosition', {
  description: 'Derived: `position` moved to the epoch of the position matched by SIMBAD\'s proper motion, and its '
    + 'parallax and radial velocity where SIMBAD gives them: along a straight line in space, with the perspective '
    + 'and light-time effects, as Astropy\'s apply_space_motion and ERFA\'s pmsafe move a star. The separation is '
    + 'measured from here.',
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
    description: 'Where its space motion takes the object by the position\'s epoch. Null when the epochs agree, or '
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
  + 'every SIMBAD object is moved to that epoch before it is measured, by its proper motion, parallax and radial '
  + 'velocity, so a fast-moving star still matches where it is now. `moved` says where it was moved to; '
  + '`position` stays as published.\n\n'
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

/**
 * How much further than its proper motion times the years a star may move: for light time, and
 * for its proper motion growing as it comes nearer (perspective acceleration). Barnard's star's
 * grows by 0.6% over a century; a star slower than FAST_MOVER_MAS_YR would need to be within
 * 2 pc and approaching at 200 km/s to pass 1%.
 */
export const REACH_MARGIN = 1.01

/** Slack on a reach, in degrees (10 mas), beyond the bounds below. */
export const REACH_SLACK_DEG = 0.01 / 3600

/**
 * The most a star's reach can grow over its proper motion times the years, as the bound in
 * searchMoving caps it: the fast movers are first found within this of each position, by
 * declination alone, and then measured against their own reach.
 */
const FAST_MOVER_GROWTH = 2

/** How far the pixel search reaches, in degrees: the radius, and how far an object slower than FAST_MOVER_MAS_YR can move. */
export function pixelReachDeg(radiusDeg: number, epoch: number): number {
  const years = Math.abs(epoch - SIMBAD_EPOCH)
  if (years === 0) return radiusDeg
  return radiusDeg + (REACH_MARGIN * FAST_MOVER_MAS_YR * years) / MAS_PER_DEG + REACH_SLACK_DEG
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
  return positions.some((p) => p.epoch !== SIMBAD_EPOCH)
    ? searchMoving(sql, positions, radiusDeg, limit)
    : searchStill(sql, positions, radiusDeg, limit)
}

/**
 * The positions, the pixel ranges each searches, and the candidates found there: SIMBAD's
 * pixels, the fallback pixels, and with `moving`, the fast movers within reach of each
 * position at another epoch. One row per position and object.
 */
function candidatesFor(sql: Sql, positions: Valid[], radiusDeg: number, moving: boolean): Fragment {
  const q = JSON.stringify(positions.map((p) => [p.i, p.ra, p.dec, p.epoch - SIMBAD_EPOCH]))
  const ranges = JSON.stringify(positions.flatMap((p) =>
    coneRanges(p.ra, p.dec, pixelReachDeg(radiusDeg, p.epoch)).map(([lo, hi]) => [p.i, String(lo), String(hi)])))
  return sql`
    q as (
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
      -- The fast movers, for positions at another epoch, each within reach of how far it can
      -- move, by declination. searchMoving then holds each to its own reach.
      select q.i, 's:' || m.simbad_oid, m.simbad_oid, null, m.ra, m.dec, 'simbad', null
      from q
      join sky_fast_movers m
        on q.dt <> 0
       and abs(m.dec - q.dec) <= ${radiusDeg}::float8
         + ${REACH_MARGIN * FAST_MOVER_GROWTH}::float8 * m.pm * abs(q.dt) / ${MAS_PER_DEG}::float8
         + ${REACH_SLACK_DEG}::float8` : sql``}
    ),
    candidates as (
      select distinct on (i, key) * from found order by i, key
    )`
}

/** The details read for each match kept: its catalog release, SIMBAD's errors, and its object. */
const DETAILS = (sql: Sql, rows: Fragment) => sql`
  left join catalog_releases rel on rel.id = ${rows}.release_id
  left join simbad.basic b on b.oid = ${rows}.simbad_oid
  left join object_catalog_records ocr on ocr.catalog_id = 'simbad' and ocr.record_key = ${rows}.simbad_oid::text
  left join astronomical_objects m on m.id = coalesce(ocr.object_id, ${rows}.own_object)
  left join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)`

/** Every position at J2000: nothing moves, and one statement measures, ranks and limits. */
async function searchStill(sql: Sql, positions: Valid[], radiusDeg: number, limit: number): Promise<MatchRow[]> {
  return sql<MatchRow[]>`
    with ${candidatesFor(sql, positions, radiusDeg, false)},
    measured as (
      select c.i, c.key, c.simbad_oid, c.own_object, c.ra, c.dec, c.catalog,
             coalesce(c.release_id, b.catalog_release_id) as release_id,
             b.pmra, b.pmdec, b.pm_err_maj, q.dt, s.sep_deg
      from candidates c
      join q using (i)
      left join simbad.basic b on b.oid = c.simbad_oid
      cross join lateral (select ${separation(sql, sql`c.ra`, sql`c.dec`, sql`q.ra`, sql`q.dec`)} as sep_deg) s
      where s.sep_deg <= ${radiusDeg}::float8
    ),
    ranked as (
      select *, row_number() over (partition by i order by sep_deg, key collate "C") as rank,
             count(*) over (partition by i) as total
      from measured
    )
    select r.i, r.key, r.sep_deg, r.total::int as total, r.ra, r.dec, null::float8 as ra_t, null::float8 as dec_t,
           r.dt, r.pmra, r.pmdec, r.pm_err_maj, r.catalog, rel.release_identifier as release,
           r.simbad_oid::text as simbad_oid, b.coo_err_maj, b.coo_err_min, b.coo_err_angle, b.coo_qual,
           b.coo_bibcode, o.coord_frame, o.coord_epoch, o.id as object_id, o.canonical_name, o.object_type
    from ranked r
    ${DETAILS(sql, sql`r`)}
    where r.rank <= ${limit}
    order by r.i, r.rank`
}

/** pc per km/s per Julian year: how far a radial velocity carries a star in a year. */
const PC_PER_KM_S_YEAR = 1.0227121650537077e-6

interface Candidate {
  i: number
  key: string
  simbad_oid: string | null
  own_object: string | null
  ra: number
  dec: number
  catalog: string
  release_id: string | null
  pmra: number | null
  pmdec: number | null
  pm_err_maj: number | null
  plx: number | null
  rv: number | null
  dt: number
}

interface Details {
  i: number
  key: string
  release: string | null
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

/** The great-circle angle in degrees between two positions in degrees, by the same haversine as the SQL. */
function separationDeg(ra: number, dec: number, ra0: number, dec0: number): number {
  const rad = Math.PI / 180
  const a = Math.sin(((dec - dec0) * rad) / 2) ** 2
    + Math.cos(dec * rad) * Math.cos(dec0 * rad) * Math.sin(((ra - ra0) * rad) / 2) ** 2
  return (2 * Math.asin(Math.min(1, Math.sqrt(a)))) / rad
}

/**
 * Some position at another epoch. The database keeps each candidate that could lie within the
 * radius once moved: its published position within the radius plus how far it can travel, its
 * proper motion times the years, raised for a star coming nearer by its parallax and radial
 * velocity (its proper motion grows as its distance falls), with slack for the light time. The
 * Worker then moves each by moveStar, measures, ranks and limits, and reads the details of the
 * matches kept.
 */
async function searchMoving(sql: Sql, positions: Valid[], radiusDeg: number, limit: number): Promise<MatchRow[]> {
  const reach = sql`case when q.dt <> 0 and b.pmra is not null and b.pmdec is not null
    then ${REACH_MARGIN}::float8 * sqrt(b.pmra ^ 2 + b.pmdec ^ 2) * abs(q.dt) / ${MAS_PER_DEG}::float8
         / (case when b.plx_value > 0 and b.rvz_radvel is not null
              then greatest(${1 / FAST_MOVER_GROWTH}::float8,
                            1 - abs(b.rvz_radvel) * abs(q.dt) * ${PC_PER_KM_S_YEAR}::float8 * b.plx_value / 1000)
              else 1 end)
         + ${REACH_SLACK_DEG}::float8
    else 0 end`
  // Each epoch's interval, as TDB times, made once: moveStar counts from SIMBAD's J2000.
  const epochOf = new Map(positions.map((p) => [p.i, p]))
  const times = new Map<number, Time>()
  const tdbAt = (epoch: number) => {
    let t = times.get(epoch)
    if (!t) times.set(epoch, (t = time(epoch, { format: 'jyear' }).tdb))
    return t
  }
  const from = tdbAt(SIMBAD_EPOCH)

  // The rows are measured as they arrive and not kept (forEach): a crowded batch has hundreds of
  // thousands of candidates, too many to hold in a Worker. Each position keeps its count and its
  // nearest `limit`, ties by key in byte order (as the SQL's collate "C").
  type Measured = Candidate & { sep_deg: number; ra_t: number | null; dec_t: number | null }
  const before = (a: Measured, b: Measured) => a.sep_deg < b.sep_deg || (a.sep_deg === b.sep_deg && a.key < b.key)
  const byPosition = new Map<number, { total: number; nearest: Measured[] }>()
  await sql<Candidate[]>`
    with ${candidatesFor(sql, positions, radiusDeg, true)}
    select c.i, c.key, c.simbad_oid::text as simbad_oid, c.own_object::text as own_object, c.ra, c.dec, c.catalog,
           coalesce(c.release_id, b.catalog_release_id)::text as release_id,
           b.pmra, b.pmdec, b.pm_err_maj, b.plx_value as plx, b.rvz_radvel as rv, q.dt
    from candidates c
    join q using (i)
    left join simbad.basic b on b.oid = c.simbad_oid
    where ${separation(sql, sql`c.ra`, sql`c.dec`, sql`q.ra`, sql`q.dec`)} <= ${radiusDeg}::float8 + ${reach}`
    .forEach((c) => {
      const p = epochOf.get(c.i)
      if (!p) return
      let raT: number | null = null
      let decT: number | null = null
      if (c.dt !== 0 && c.pmra !== null && c.pmdec !== null) {
        const moved = moveStar({
          raDeg: c.ra, decDeg: c.dec, pmRaCosdecMasYr: c.pmra, pmDecMasYr: c.pmdec,
          parallaxMas: c.plx, radialVelocityKmS: c.rv,
        }, from, tdbAt(p.epoch))
        raT = moved.raDeg
        decT = moved.decDeg
      }
      const sep = separationDeg(raT ?? c.ra, decT ?? c.dec, p.ra, p.dec)
      if (sep > radiusDeg) return
      let entry = byPosition.get(c.i)
      if (!entry) byPosition.set(c.i, (entry = { total: 0, nearest: [] }))
      entry.total++
      const m: Measured = { ...c, sep_deg: sep, ra_t: raT, dec_t: decT }
      const { nearest } = entry
      if (nearest.length === limit && !before(m, nearest[limit - 1] as Measured)) return
      let at = nearest.length === limit ? limit - 1 : nearest.length
      while (at > 0 && before(m, nearest[at - 1] as Measured)) {
        nearest[at] = nearest[at - 1] as Measured
        at--
      }
      nearest[at] = m
    })

  const kept: (Measured & { total: number })[] = []
  for (const [, { total, nearest }] of [...byPosition].sort(([a], [b]) => a - b)) {
    for (const m of nearest) kept.push({ ...m, total })
  }
  if (kept.length === 0) return []

  const selected = JSON.stringify(kept.map((m) => [m.i, m.key, m.simbad_oid, m.own_object, m.release_id]))
  const details = await sql<Details[]>`
    with sel as (
      select (e->>0)::int as i, e->>1 as key, (e->>2)::bigint as simbad_oid, (e->>3)::uuid as own_object,
             (e->>4)::bigint as release_id
      from json_array_elements(${selected}::text::json) e
    )
    select sel.i, sel.key, rel.release_identifier as release, b.coo_err_maj, b.coo_err_min, b.coo_err_angle,
           b.coo_qual, b.coo_bibcode, o.coord_frame, o.coord_epoch, o.id as object_id, o.canonical_name, o.object_type
    from sel
    ${DETAILS(sql, sql`sel`)}`
  const detailOf = new Map(details.map((d) => [`${d.i} ${d.key}`, d]))

  return kept.map((m) => {
    const d = detailOf.get(`${m.i} ${m.key}`)
    return {
      i: m.i, key: m.key, sep_deg: m.sep_deg, total: m.total, ra: m.ra, dec: m.dec, ra_t: m.ra_t, dec_t: m.dec_t,
      dt: m.dt, pmra: m.pmra, pmdec: m.pmdec, pm_err_maj: m.pm_err_maj, catalog: m.catalog,
      release: d?.release ?? null, simbad_oid: m.simbad_oid,
      coo_err_maj: d?.coo_err_maj ?? null, coo_err_min: d?.coo_err_min ?? null, coo_err_angle: d?.coo_err_angle ?? null,
      coo_qual: d?.coo_qual ?? null, coo_bibcode: d?.coo_bibcode ?? null, coord_frame: d?.coord_frame ?? null,
      coord_epoch: d?.coord_epoch ?? null, object_id: d?.object_id ?? null, canonical_name: d?.canonical_name ?? null,
      object_type: d?.object_type ?? null,
    }
  })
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
            ? { kind: 'symmetric', value: Math.hypot(row.coo_err_maj, row.pm_err_maj * Math.abs(row.dt)), unit: 'mas' }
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
