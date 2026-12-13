// 3D searches over the nearby-stars table (CNS5 inside 25 pc of the Sun, GCNS out to about
// 100 pc). Positions there are heliocentric x/y/z in parsecs at 1000/parallax, under a
// GiST index, so a sphere search is an index lookup on the sphere's bounding box followed
// by an exact distance check.
//
//   GET /objects/{identifier}/nearby          stars within a radius of an object
//   GET /sky/nearby                           stars within a radius of a point in space
//   GET /objects/{identifier}/distance/{other} the distance between two stars
import { z } from '@hono/zod-openapi'
import { apiRoute, cursorParam, hasPlanetsParam } from './router.ts'
import type { Sql } from '../db.ts'
import { ApiError } from './envelope.ts'
import { gaiaDr4SourceOfObjectId, gaiaSourceOfObjectId } from './gaia-objects.ts'
import { gaia } from './gaia-sources.ts'
import { objectSummary } from './objects.ts'
import { distanceParam, parseDistance } from './quantities.ts'
import {
  AmbiguousSchema, DistanceBetweenResponseSchema, IdentifierSchema, InvalidRequestSchema, NearbyResponseSchema,
  UnknownIdentifierSchema, OutsideCoverageSchema, PointNearbyResponseSchema, json, commonErrors,
  type NearbyResponse, type NearbyStar, type ObjectSummary, type StarPhotometry,
} from './schemas.ts'

/** GCNS's volume: the table holds stars to about this distance from the Sun. */
export const VOLUME_RADIUS_PC = 100
const MAX_RADIUS_PC = 100
const MAX_POINT_DISTANCE_PC = 1000
const MAX_LIMIT = 1000
const LIMIT_MESSAGE = `limit must be a whole number from 1 to ${MAX_LIMIT}.`
const RA_MESSAGE = 'ra must be a number of degrees from 0 up to (not including) 360.'
const DEC_MESSAGE = 'dec must be a number of degrees from -90 to 90.'

const DATA_NOTE =
  '**Data.** Stars come from one table merging CNS5 (the Fifth Catalogue of Nearby Stars, inside 25 pc of '
  + 'the Sun) and GCNS (the Gaia Catalogue of Nearby Stars, to about 100 pc).\n\n'
  + '**Distances are derived, not published.** Each star sits at 1000 / parallax along its line of sight, '
  + 'and distances between stars are straight lines between such positions. Uncertainties are propagated to '
  + 'first order from the parallax errors. 1000 / parallax is biased when the parallax error exceeds about '
  + '20% of the parallax, so check `parallax`. Two catalogs\' parallaxes for the components of one system '
  + '(say Hipparcos for one star, Gaia for the other) can differ by more than their errors, which then shows '
  + 'as a separation larger than the true one.'
const COVERAGE_NOTE =
  '**Coverage.** Stars beyond about 100 pc from the Sun are missing, so a sphere reaching past that is '
  + 'incomplete, and `metadata.coverage.sphere_inside_volume` is false. Neither catalog is complete for the '
  + 'faintest objects, such as cool brown dwarfs.'
const PHOTOMETRY_NOTE =
  '**Photometry.** Each star carries its Gaia G, BP and RP as published, CNS5\'s G and G - RP from Hipparcos for '
  + 'the bright stars Gaia has no G for, and the color and absolute magnitudes derived from them, exactly as '
  + '`GET /stars` gives them. Its description explains them.'

/** A decimal number of degrees, checked by `range`. Blank or anything else non-numeric is rejected. */
export function degreesParam(message: string, range: z.ZodNumber) {
  return z.string()
    .regex(/^\s*[-+]?(\d+(\.\d*)?|\.\d+)\s*$/, message)
    .transform(Number)
    .pipe(range)
}

export const pageParams = {
  limit: z.coerce.number<string>({ error: LIMIT_MESSAGE }).int(LIMIT_MESSAGE).min(1, LIMIT_MESSAGE)
    .max(MAX_LIMIT, LIMIT_MESSAGE).default(100)
    .openapi({ description: 'Stars per page.' }),
  cursor: cursorParam(),
}

const sphereParams = {
  radius: distanceParam('radius', MAX_RADIUS_PC).openapi({
    description: `How far to search: a number and a unit, \`pc\` or \`ly\`. At most ${MAX_RADIUS_PC} pc.`,
    example: '10 ly',
  }),
  has_planets: hasPlanetsParam('With `true`, only stars the NASA Exoplanet Archive lists planets for. Leave it out for every star.'),
  ...pageParams,
}

const errorResponses = {
  300: json(AmbiguousSchema, 'An identifier names several objects equally well. `details.candidates` lists them.'),
  400: json(InvalidRequestSchema, 'A parameter is missing or invalid.'),
  404: json(UnknownIdentifierSchema, 'No object is known by an identifier.'),
  422: json(OutsideCoverageSchema, 'An object is not a star in the nearby-stars table, nor a planet orbiting one.'),
  ...commonErrors,
}

export const listNearbyRoute = apiRoute({
  method: 'get',
  path: '/objects/{identifier}/nearby',
  operationId: 'listNearbyStars',
  tags: ['Spatial'],
  summary: 'List stars near an object',
  description:
    'Resolves the identifier as `GET /objects/{identifier}` does, and returns the stars within `radius` of it '
    + 'in 3D, nearest first. The target must be in the nearby-stars table; a planet is replaced by the star it '
    + 'orbits, and anything else is a 422 `outside_coverage`.\n\n'
    + `${DATA_NOTE} Stars are selected by their nominal distance.\n\n${PHOTOMETRY_NOTE}\n\n${COVERAGE_NOTE}`,
  request: {
    params: z.object({
      identifier: IdentifierSchema.openapi({ description: 'The center: a name, designation or object id.', example: 'Proxima Centauri' }),
    }),
    query: z.object(sphereParams),
  },
  responses: {
    200: json(NearbyResponseSchema, 'The stars, nearest first, possibly none.'),
    ...errorResponses,
  },
})

export const nearPointRoute = apiRoute({
  method: 'get',
  path: '/sky/nearby',
  operationId: 'listStarsNearPoint',
  tags: ['Spatial'],
  summary: 'List stars near a point in space',
  description:
    'Returns the stars within `radius` of a point given by its ICRS coordinates and its distance from the Sun, '
    + 'nearest first. Coordinates are decimal degrees, as in VO Cone Search.\n\n'
    + `${DATA_NOTE} The point is taken as exact, so only the stars' parallax errors enter the uncertainties.\n\n`
    + `${PHOTOMETRY_NOTE}\n\n${COVERAGE_NOTE}`,
  request: {
    query: z.object({
      ra: degreesParam(RA_MESSAGE, z.number().min(0, RA_MESSAGE).lt(360, RA_MESSAGE))
        .openapi({ description: 'Right ascension, ICRS, in decimal degrees: 0 up to 360.', example: '217.39' }),
      dec: degreesParam(DEC_MESSAGE, z.number().min(-90, DEC_MESSAGE).max(90, DEC_MESSAGE))
        .openapi({ description: 'Declination, ICRS, in decimal degrees: -90 to 90.', example: '-62.68' }),
      distance: distanceParam('distance', MAX_POINT_DISTANCE_PC).openapi({
        description: `The point's distance from the Sun: a number and a unit, \`pc\` or \`ly\`. At most ${MAX_POINT_DISTANCE_PC} pc.`,
        example: '4.24 ly',
      }),
      ...sphereParams,
    }),
  },
  responses: {
    200: json(PointNearbyResponseSchema, 'The stars, nearest first, possibly none.'),
    400: errorResponses[400],
    ...commonErrors,
  },
})

export const distanceRoute = apiRoute({
  method: 'get',
  path: '/objects/{identifier}/distance/{other}',
  operationId: 'getDistance',
  tags: ['Spatial'],
  summary: 'The distance between two stars',
  description:
    'Resolves both identifiers as `GET /objects/{identifier}` does, and returns the straight-line distance '
    + 'between them. Both must be in the nearby-stars table; a planet is replaced by the star it orbits.\n\n'
    + DATA_NOTE,
  request: {
    params: z.object({
      identifier: IdentifierSchema.openapi({ description: 'One star: a name, designation or object id.', example: 'Proxima Centauri' }),
      other: IdentifierSchema.openapi({ description: 'The other star.', example: 'TRAPPIST-1' }),
    }),
  },
  responses: {
    200: json(DistanceBetweenResponseSchema, 'The distance.'),
    ...errorResponses,
  },
})

export interface StarRow {
  source_catalog_id: 'cns5' | 'gcns'
  source_row: number
  release: string | null
  cns5_id: number | null
  gj: string | null
  component: string | null
  hip: number | null
  gaia_dr3: string | null
  ra_deg: number | null
  dec_deg: number | null
  coord_epoch: number | null
  parallax_mas: number | null
  parallax_error_mas: number | null
  distance_pc: number
  x_pc: number
  y_pc: number
  z_pc: number
  /** How the row is linked to its object (nearby.star_objects.rank): 4 means through SIMBAD. */
  link_rank: number | null
}

/** The published magnitudes and the values derived from them (PHOTOMETRY_COLUMNS). */
export interface PhotometryRow {
  g_mag: number | null
  g_mag_error: number | null
  bp_mag: number | null
  rp_mag: number | null
  bp_rp: number | null
  absolute_g_mag: number | null
  g_mag_from_hip: number | null
  g_mag_from_hip_error: number | null
  g_rp_from_hip: number | null
  g_rp_from_hip_error: number | null
  absolute_g_mag_from_hip: number | null
  parallax_mas: number | null
  parallax_error_mas: number | null
}

interface ResultRow extends StarRow, PhotometryRow {
  separation_pc: number
  planet_count: number
  object_id: string | null
  canonical_name: string | null
  object_type: string | null
}

/** Ranks 1 and 2 are the star's own catalog records; 3 and 4 a shared Gaia DR3 id. */
export function matchedBy(rank: number): 'catalog_record' | 'shared_gaia_dr3' {
  return rank <= 2 ? 'catalog_record' : 'shared_gaia_dr3'
}

/** Where a sphere search is centered. */
interface Center {
  /** Identifies the center in cursors. */
  key: string
  x: number
  y: number
  z: number
  distance_pc: number
  /** One sigma of distance_pc; 0 for an exact point, null when unknown. */
  sigma_pc: number | null
  /** The center's own row, left out of the results. */
  exclude: [catalog: string, row: number] | null
}

/** The star that stands for an object: its own row, or for a planet its host's. */
interface StarOf {
  row: StarRow
  object: ObjectSummary
  via: 'target' | 'host_star'
}

interface SphereQuery {
  radius: string
  has_planets?: 'true' | 'false'
  limit: number
  cursor?: string
}

export const STAR_COLUMNS = (sql: Sql) => sql`
  n.catalog_release_id, n.source_catalog_id, n.source_row, n.cns5_id, n.gj, n.component, n.hip,
  n.gaia_dr3_source_id::text as gaia_dr3, n.ra_deg, n.dec_deg, n.coord_epoch,
  n.parallax_mas, n.parallax_error_mas, n.distance_pc, n.x_pc, n.y_pc, n.z_pc`

/**
 * The derived photometry as float8 expressions on nearby.stars `n`. GET /stars bounds and
 * sorts on these very expressions, so every route shows exactly the value it compared.
 *
 * Postgres's log() of a float8 is base 10. The Sun has no parallax, so no absolute
 * magnitude. BP - RP is rounded to 1e-9 mag: the magnitudes are published to at most 7
 * decimals, so this is their exact decimal difference (checked on every row of the
 * current release), 1.4789 rather than float8's 1.4788999999999999, at no cost, where
 * numeric arithmetic would triple a scan.
 */
export const ABSOLUTE_G_MAG = (sql: Sql) =>
  sql`(case when n.parallax_mas > 0 then n.g_mag + 5 * log(n.parallax_mas) - 10 end)`
/** The same from CNS5's G estimated from Hipparcos, for the stars that have no Gaia G. */
export const ABSOLUTE_G_MAG_FROM_HIP = (sql: Sql) =>
  sql`(case when n.parallax_mas > 0 then n.g_mag_from_hip + 5 * log(n.parallax_mas) - 10 end)`
export const BP_RP = (sql: Sql) => sql`(round((n.bp_mag - n.rp_mag) * 1e9) / 1e9)`

/** The columns of a PhotometryRow, besides the parallax (STAR_COLUMNS has it). */
export const PHOTOMETRY_COLUMNS = (sql: Sql) => sql`
  n.g_mag, n.g_mag_error, n.bp_mag, n.rp_mag, ${BP_RP(sql)} as bp_rp, ${ABSOLUTE_G_MAG(sql)} as absolute_g_mag,
  n.g_mag_from_hip, n.g_mag_from_hip_error, n.g_rp_from_hip, n.g_rp_from_hip_error,
  ${ABSOLUTE_G_MAG_FROM_HIP(sql)} as absolute_g_mag_from_hip`

/** 5 / ln 10: d(5 log10 p) / dp = 5 / (p ln 10). */
const FIVE_OVER_LN10 = 5 / Math.LN10

/**
 * Published G, BP and RP, CNS5's G and G - RP from Hipparcos, and the color and absolute
 * magnitudes derived from them.
 */
export function photometry(row: PhotometryRow): StarPhotometry {
  const published = (value: number | null, error: number | null) =>
    value === null ? null : { value, unit: 'mag' as const, uncertainty: symmetric(error) }
  // The absolute magnitude of an apparent one, which the SQL gives only with a positive parallax.
  const absolute = (value: number | null, gError: number | null) => {
    if (value === null) return null
    const parallaxTerm = row.parallax_mas !== null && row.parallax_error_mas !== null
      ? FIVE_OVER_LN10 * row.parallax_error_mas / row.parallax_mas
      : null
    return {
      value,
      unit: 'mag' as const,
      uncertainty: symmetric(parallaxTerm !== null && gError !== null ? Math.hypot(gError, parallaxTerm) : null),
      parallax_uncertainty: symmetric(parallaxTerm),
    }
  }
  return {
    g_mag: published(row.g_mag, row.g_mag_error),
    bp_mag: published(row.bp_mag, null),
    rp_mag: published(row.rp_mag, null),
    bp_rp: row.bp_rp === null ? null : { value: row.bp_rp, unit: 'mag', uncertainty: null },
    absolute_g_mag: absolute(row.absolute_g_mag, row.g_mag_error),
    g_mag_from_hip: published(row.g_mag_from_hip, row.g_mag_from_hip_error),
    g_rp_from_hip: published(row.g_rp_from_hip, row.g_rp_from_hip_error),
    absolute_g_mag_from_hip: absolute(row.absolute_g_mag_from_hip, row.g_mag_from_hip_error),
  }
}

/** GET /objects/{identifier}/nearby, after the identifier is resolved. */
export async function searchNearby(sql: Sql, targetId: string, query: SphereQuery) {
  const target = await objectSummary(sql, targetId)
  const star = await starFor(sql, target)
  const center = rowCenter(star.row)
  const result = await sphereSearch(sql, center, query)
  const metadata: Omit<NearbyResponse['metadata'], 'api_version' | 'generated_at' | 'resolution' | 'catalogs'> = {
    target,
    center: centerView(star),
    query: { radius: result.radius, has_planets: result.hasPlanets },
    coverage: result.coverage,
    page: result.page,
  }
  return { data: result.data, metadata, catalogs: [...result.catalogs, ...starCatalogs(star)] }
}

/** GET /sky/nearby. */
export async function searchNearPoint(sql: Sql, query: SphereQuery & { ra: number; dec: number; distance: string }) {
  const distance = parseDistance(query.distance)
  if (!distance) throw invalidQuery('distance', 'distance must be a distance with a unit.')
  const ra = query.ra * Math.PI / 180
  const dec = query.dec * Math.PI / 180
  const d = distance.pc
  const center: Center = {
    key: `point:${query.ra}:${query.dec}:${d}`,
    x: d * Math.cos(dec) * Math.cos(ra),
    y: d * Math.cos(dec) * Math.sin(ra),
    z: d * Math.sin(dec),
    distance_pc: d,
    sigma_pc: 0,
    exclude: null,
  }
  const result = await sphereSearch(sql, center, query)
  return {
    data: result.data,
    metadata: {
      center: {
        position: { ra: query.ra, dec: query.dec, unit: 'deg' as const, frame: 'ICRS' as const, epoch: null },
        distance_from_sun: { value: d, unit: 'pc' as const, uncertainty: null },
      },
      query: { ra: query.ra, dec: query.dec, distance, radius: result.radius, has_planets: result.hasPlanets },
      coverage: result.coverage,
      page: result.page,
    },
    catalogs: result.catalogs,
  }
}

/** GET /objects/{identifier}/distance/{other}, after both identifiers are resolved. */
export async function distanceBetween(sql: Sql, fromId: string, toId: string) {
  const [fromObject, toObject] = await Promise.all([objectSummary(sql, fromId), objectSummary(sql, toId)])
  const [from, to] = await Promise.all([starFor(sql, fromObject), starFor(sql, toObject)])
  const value = Math.hypot(to.row.x_pc - from.row.x_pc, to.row.y_pc - from.row.y_pc, to.row.z_pc - from.row.z_pc)
  return {
    data: {
      distance: { value, unit: 'pc' as const, uncertainty: symmetric(separationError(to.row, rowCenter(from.row))) },
      from: centerView(from),
      to: centerView(to),
    },
    catalogs: [...starCatalogs(from), ...starCatalogs(to)],
  }
}

/** The stars in a sphere around `center`, nearest first, one page at a time. */
async function sphereSearch(sql: Sql, center: Center, query: SphereQuery) {
  const radius = parseDistance(query.radius)
  if (!radius) throw invalidQuery('radius', 'radius must be a distance with a unit.') // validated already
  const hasPlanets = query.has_planets === 'true'
  const after = query.cursor ? decodeCursor(query.cursor, { center: center.key, radius_pc: radius.pc, has_planets: hasPlanets }) : null

  const centerCube = sql`cube(array[${center.x}::float8, ${center.y}::float8, ${center.z}::float8])`
  const inSphere = sql`
    n.position <@ cube_enlarge(${centerCube}, ${radius.pc}::float8, 3)
    and (n.position <-> ${centerCube}) <= ${radius.pc}::float8
    ${center.exclude
      ? sql`and (n.source_catalog_id, n.source_row) <> (${center.exclude[0]}::text, ${center.exclude[1]}::int)`
      : sql``}
    ${hasPlanets ? sql`and hs.planets > 0` : sql``}`
  const hostStars = hostStarsCte(sql)
  const hostJoin = sql`
    left join host_stars hs on hs.catalog_release_id = n.catalog_release_id
                           and hs.source_catalog_id = n.source_catalog_id and hs.source_row = n.source_row`

  const [rows, [{ total }]] = await Promise.all([
    sql<ResultRow[]>`
      with ${hostStars},
      page as (
        select ${STAR_COLUMNS(sql)}, ${PHOTOMETRY_COLUMNS(sql)}, n.source_release_id,
               coalesce(hs.planets, 0) as planet_count,
               n.position <-> ${centerCube} as separation_pc
        from nearby.stars n
        ${hostJoin}
        where ${inSphere}
          ${after ? sql`and ((n.position <-> ${centerCube}) > ${after[0]}::float8
                    or ((n.position <-> ${centerCube}) = ${after[0]}::float8
                        and (n.source_catalog_id, n.source_row) > (${after[1]}::text, ${after[2]}::int)))` : sql``}
        order by separation_pc, n.source_catalog_id, n.source_row
        limit ${query.limit + 1}
      )
      select p.*, rel.release_identifier as release,
             obj.id as object_id, obj.canonical_name, obj.object_type, obj.rank as link_rank
      from page p
      left join catalog_releases rel on rel.id = p.source_release_id
      ${bestObjectJoin(sql)}
      order by p.separation_pc, p.source_catalog_id, p.source_row`,
    sql<{ total: number }[]>`
      with ${hostStars}
      select count(*)::int as total
      from nearby.stars n
      ${hostJoin}
      where ${inSphere}`,
  ])

  const more = rows.length > query.limit
  const page = more ? rows.slice(0, query.limit) : rows
  const last = page.at(-1)
  const nextCursor = more && last
    ? encodeCursor({
        center: center.key, radius_pc: radius.pc, has_planets: hasPlanets,
        after: [last.separation_pc, last.source_catalog_id, last.source_row],
      })
    : null

  const data: NearbyStar[] = page.map((row) => ({
    object: row.object_id && row.canonical_name && row.link_rank !== null
      ? { id: row.object_id, canonical_name: row.canonical_name, object_type: row.object_type, matched_by: matchedBy(row.link_rank) }
      : null,
    designations: { cns5: row.cns5_id, gj: row.gj, component: row.component, hip: row.hip, gaia_dr3: row.gaia_dr3 },
    position: position(row),
    parallax: row.parallax_mas === null ? null : {
      value: row.parallax_mas,
      unit: 'mas' as const,
      uncertainty: symmetric(row.parallax_error_mas),
    },
    distance: { value: row.separation_pc, unit: 'pc' as const, uncertainty: symmetric(separationError(row, center)) },
    distance_from_sun: distanceFromSun(row),
    planet_count: row.planet_count,
    photometry: photometry(row),
    source: source(row),
  }))

  return {
    data,
    radius: { value: radius.value, unit: radius.unit, pc: radius.pc },
    hasPlanets,
    coverage: {
      volume_radius_pc: VOLUME_RADIUS_PC,
      sphere_inside_volume: center.distance_pc + radius.pc <= VOLUME_RADIUS_PC,
    },
    page: { limit: query.limit, total, next_cursor: nextCursor },
    catalogs: [
      'nearby-stars', ...page.map((r) => r.source_catalog_id),
      ...(page.some((r) => r.planet_count > 0) || hasPlanets ? ['nasa-exoplanet-archive'] : []),
      ...(page.some((r) => r.link_rank === 4) ? ['simbad'] : []),
    ],
  }
}

/**
 * CTEs `hosts` and `host_stars`: the nearby-stars rows of stars the archive lists planets
 * for, with how many, through the same object links that name the results and find a
 * target's row (nearby.star_objects, db/migrations/0007). Join `host_stars` on
 * (catalog_release_id, source_catalog_id, source_row). Only the archive's planets count,
 * as `planet_count` and `has_planets` are documented: the Sun's, from the Solar System
 * compilation, don't.
 */
export function hostStarsCte(sql: Sql) {
  return sql`
    hosts as (
      select coalesce(m.merged_into, m.id) as id, count(*)::int as planets
      from object_relations x
      join astronomical_objects m on m.id = x.related_object_id
      where x.relation = 'orbits' and x.source_catalog_id = 'nasa-exoplanet-archive'
      group by 1
    ),
    host_stars as (
      select so.catalog_release_id, so.source_catalog_id, so.source_row, max(h.planets) as planets
      from nearby.star_objects so
      join hosts h on h.id = so.object_id
      group by 1, 2, 3
    )`
}

/**
 * Joins `obj` (id, canonical_name, object_type, rank): the object the nearby-stars row `p`
 * stands for, by its most direct link (nearby.star_objects.rank), merges followed.
 */
export function bestObjectJoin(sql: Sql) {
  return sql`
      left join lateral (
        select o.id, o.canonical_name, o.object_type, so.rank
        from nearby.star_objects so
        join astronomical_objects m on m.id = so.object_id
        join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
        where so.catalog_release_id = p.catalog_release_id
          and so.source_catalog_id = p.source_catalog_id and so.source_row = p.source_row
        order by so.rank, o.id
        limit 1
      ) obj on true`
}

/** The star standing for an object: its own row, or the row of the star a planet orbits. */
async function starFor(sql: Sql, object: ObjectSummary): Promise<StarOf> {
  const own = await starOf(sql, object.id)
  if (own) return { row: own, object, via: 'target' }
  const [host] = await sql<{ id: string }[]>`
    select related_object_id as id from object_relations
    where object_id = ${object.id} and relation = 'orbits'
    order by confidence desc limit 1`
  const hostRow = host ? await starOf(sql, host.id) : null
  if (!host || !hostRow) {
    throw new ApiError(422, 'outside_coverage',
      `Nearby search covers stars within about ${VOLUME_RADIUS_PC} pc of the Sun, and `
      + `${object.canonical_name} is not one of them${host ? ', nor is the star it orbits' : ''}.`)
  }
  return { row: hostRow, object: await objectSummary(sql, host.id), via: 'host_star' }
}

/**
 * An object's row in the nearby-stars table, through the links that also name search
 * results (nearby.star_objects): a CNS5 row first, then the most direct link.
 */
async function starOf(sql: Sql, objectId: string): Promise<StarRow | null> {
  // A Gaia source with no stored object has no link, but may still be a row: most of the
  // table's rows are GCNS's, keyed by Gaia DR3 source id. A DR4 source is found by its DR3
  // counterpart's (ESA's, else the same number's by position).
  const dr4Source = gaiaDr4SourceOfObjectId(objectId)
  const gaiaSource = dr4Source !== null
    ? (await gaia().dr3Of(dr4Source))?.source ?? null
    : gaiaSourceOfObjectId(objectId)
  if (dr4Source !== null && gaiaSource === null) return null
  if (gaiaSource !== null) {
    const [own] = await sql<StarRow[]>`
      select ${STAR_COLUMNS(sql)}, rel.release_identifier as release, 2 as link_rank
      from nearby.stars n
      left join catalog_releases rel on rel.id = n.source_release_id
      where n.gaia_dr3_source_id = ${gaiaSource.toString()}::bigint
      order by (n.source_catalog_id = 'cns5') desc, n.source_row
      limit 1`
    return own ?? null
  }
  const [row] = await sql<StarRow[]>`
    select ${STAR_COLUMNS(sql)}, rel.release_identifier as release, so.rank as link_rank
    from nearby.star_objects so
    join nearby.stars n on n.catalog_release_id = so.catalog_release_id
                       and n.source_catalog_id = so.source_catalog_id and n.source_row = so.source_row
    left join catalog_releases rel on rel.id = n.source_release_id
    where so.object_id = ${objectId}
    order by (n.source_catalog_id = 'cns5') desc, so.rank, n.source_row
    limit 1`
  return row ?? null
}

/** The catalogs that place a star standing for an object. */
function starCatalogs(star: StarOf): string[] {
  return [
    'nearby-stars', star.row.source_catalog_id,
    ...(star.via === 'host_star' ? ['nasa-exoplanet-archive'] : []),
    ...(star.row.link_rank === 4 ? ['simbad'] : []),
  ]
}

function rowCenter(row: StarRow): Center {
  return {
    key: `${row.source_catalog_id}:${row.source_row}`,
    x: row.x_pc, y: row.y_pc, z: row.z_pc,
    distance_pc: row.distance_pc,
    sigma_pc: distanceError(row),
    exclude: [row.source_catalog_id, row.source_row],
  }
}

function centerView(star: StarOf) {
  return {
    object: star.object,
    via: star.via,
    position: position(star.row),
    distance_from_sun: distanceFromSun(star.row),
    source: source(star.row),
  }
}

export function position(row: StarRow) {
  if (row.ra_deg === null || row.dec_deg === null) return null
  return { ra: row.ra_deg, dec: row.dec_deg, unit: 'deg' as const, frame: 'ICRS' as const, epoch: row.coord_epoch }
}

export function source(row: StarRow) {
  const record = row.source_catalog_id === 'cns5' ? String(row.cns5_id) : row.gaia_dr3
  return { catalog: row.source_catalog_id, release: row.release, ...(record !== null && { record }) }
}

export function symmetric(value: number | null) {
  return value === null ? null : { kind: 'symmetric' as const, value }
}

/** One sigma of 1000/parallax: d^2 * sigma_parallax / 1000 (d in pc, parallax in mas). */
function distanceError(row: StarRow): number | null {
  if (row.distance_pc === 0) return 0 // the Sun
  if (row.parallax_error_mas === null) return null
  return row.distance_pc ** 2 * row.parallax_error_mas / 1000
}

export function distanceFromSun(row: StarRow) {
  return { value: row.distance_pc, unit: 'pc' as const, uncertainty: symmetric(distanceError(row)) }
}

/**
 * One sigma of the distance from a center to a star, to first order. Each position is a
 * distance along a fixed line of sight, so the separation D = |s - c| changes with each
 * one's distance by (s - c) . u / D, where u is that line of sight.
 */
function separationError(star: StarRow, center: Center): number | null {
  const sigmaStar = distanceError(star)
  if (sigmaStar === null || center.sigma_pc === null) return null
  const dx = star.x_pc - center.x, dy = star.y_pc - center.y, dz = star.z_pc - center.z
  const d = Math.hypot(dx, dy, dz)
  if (d === 0) return null
  let variance = 0
  if (star.distance_pc > 0) {
    const g = (dx * star.x_pc + dy * star.y_pc + dz * star.z_pc) / (star.distance_pc * d)
    variance += (g * sigmaStar) ** 2
  }
  if (center.distance_pc > 0) {
    const g = -(dx * center.x + dy * center.y + dz * center.z) / (center.distance_pc * d)
    variance += (g * center.sigma_pc) ** 2
  }
  return Math.sqrt(variance)
}

export function invalidQuery(path: string, message: string) {
  return new ApiError(400, 'invalid_request', message, { target: 'query', issues: [{ path, message }] })
}

/** Where the next page starts, for one search: center, radius and filter. */
interface Cursor {
  center: string
  radius_pc: number
  has_planets: boolean
  after: [distance: number, catalog: string, row: number]
}

function encodeCursor(cursor: Cursor): string {
  return btoa(JSON.stringify(cursor)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decodeCursor(text: string, search: Omit<Cursor, 'after'>): Cursor['after'] {
  let cursor: Cursor
  try {
    cursor = JSON.parse(atob(text.replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    throw invalidQuery('cursor', 'The cursor is not one this API issued.')
  }
  const [distance, catalog, row] = Array.isArray(cursor?.after) ? cursor.after : []
  // Checked to the column types, so an edited cursor is a 400 rather than a SQL error.
  if (typeof distance !== 'number' || !Number.isFinite(distance) || distance < 0
      || (catalog !== 'cns5' && catalog !== 'gcns')
      || typeof row !== 'number' || !Number.isInteger(row) || row < 0 || row > 2_147_483_647) {
    throw invalidQuery('cursor', 'The cursor is not one this API issued.')
  }
  if (cursor.center !== search.center || cursor.radius_pc !== search.radius_pc || cursor.has_planets !== search.has_planets) {
    throw invalidQuery('cursor', 'The cursor belongs to a different search. Repeat the same parameters.')
  }
  return [distance, catalog, row]
}
