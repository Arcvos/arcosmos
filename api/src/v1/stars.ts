// GET /api/v1/stars
//
// A search over the nearby-stars table (nearby.stars: CNS5 inside 25 pc of the Sun, GCNS
// beyond it to about 100 pc) by distance from the Sun, Gaia photometry, parallax precision
// and planets. The table is small (about 332,000 rows), so a search is a scan with the
// filters below and a top-N sort for one keyset page; the object links and planet counts
// nearby.ts uses are joined to that page only, unless has_planets filters on them.
//
// To add a filter: declare its parameter in the route's query schema, its echo in
// StarQuerySchema, its condition in conditions(), and its value in searchFingerprint, so a
// cursor can't cross searches.
import { z } from '@hono/zod-openapi'
import type { Fragment } from 'postgres'
import type { Sql } from '../db.ts'
import {
  STAR_COLUMNS, bestObjectJoin, distanceFromSun, hostStarsCte, invalidQuery, matchedBy, pageParams, position, source,
  symmetric, type StarRow,
} from './nearby.ts'
import { catalogInfo } from './objects.ts'
import {
  DISTANCE, MAGNITUDE, echoQuantity, parseQuantity, quantityParam, unitList, type Dimension, type Quantity,
} from './quantities.ts'
import { apiRoute, createRouter, cursorParam, hasPlanetsParam } from './router.ts'
import { InvalidRequestSchema, json, serverErrors } from './schemas.ts'
import {
  SORT_KEYS, StarSearchResponseSchema, type SortKey, type Star, type StarPhotometry, type StarQuery,
} from './stars-schemas.ts'

const POE_MESSAGE = 'parallax_over_error_min must be a plain number, zero or more, such as "10".'

/** 5 / ln 10: d(5 log10 p) / dp = 5 / (p ln 10). */
const FIVE_OVER_LN10 = 5 / Math.LN10

function bound(name: string, dim: Dimension, example: string, description: string) {
  const units = dim === MAGNITUDE ? 'a number, which may be negative, and the unit `mag`' : `a number and a unit: ${unitList(dim, true)}`
  return quantityParam(name, dim, example).openapi({ description: `${description} Written as ${units}.` })
}

const DESCRIPTION = [
  'Searches the nearby-stars table: every star in CNS5 (the Fifth Catalogue of Nearby Stars) inside 25 pc of the '
    + 'Sun, and GCNS (the Gaia Catalogue of Nearby Stars) beyond it to about 100 pc, the Sun included. Filter by '
    + 'distance from the Sun, Gaia brightness and color, parallax precision and known planets. Every filter is '
    + 'optional, and a star must pass all that are given. Results come in pages, ordered by `sort`.',
  '**Units.** A distance is a number and `pc` or `ly`; a magnitude or a color is a number and `mag`, and may be '
    + 'negative (`-1.5 mag`). A bare number is a 400, except for `parallax_over_error_min`, which is a ratio. '
    + '`metadata.query` echoes each bound as given and in the unit it is compared in.',
  '**What a bound compares.** Each bound is inclusive (`_min` at least, `_max` at most) and compares the nominal '
    + 'value; uncertainties are not considered. A star without the value a bound compares is left out by that bound. '
    + 'Magnitudes run backwards: a smaller magnitude is a brighter star, so `g_mag_max=6 mag` keeps the stars at least '
    + 'as bright as G = 6, and `sort=g_mag` lists the brightest first.',
  '**Photometry.** `g_mag`, `bp_mag` and `rp_mag` are Gaia EDR3 G, BP and RP as the row\'s catalog publishes them: '
    + 'CNS5\'s corrected G on CNS5 rows, Gaia\'s own on GCNS rows. Only CNS5 rows carry G\'s error; the table holds '
    + 'no BP or RP errors. Stars too bright for Gaia (Sirius A, Vega, Altair) and others Gaia did not measure have no '
    + 'G, so no absolute magnitude either: a bound on either leaves them out, and sorting by either lists them last. '
    + '`GET /objects/{identifier}` lists each catalog\'s magnitudes as published, CNS5\'s with their errors.',
  '**Derived values.** The API computes these from published values, and each field states its method:\n'
    + '- `distance_from_sun` is `1000 / parallax` (see Distance), the value `distance_min`, `distance_max` and '
    + '`sort=distance` use.\n'
    + '- `absolute_g_mag` is `M_G = G + 5 log10(parallax / mas) - 10`. Its one sigma is propagated to first order, '
    + '`sqrt(sigma_G^2 + (5 / ln(10) * sigma_parallax / parallax)^2)`, and is null where G\'s error is not available; '
    + '`parallax_uncertainty` gives the parallax term alone.\n'
    + '- `bp_rp` is `BP - RP`. Its uncertainty is null, since BP\'s and RP\'s errors are not carried.\n'
    + '- *No extinction or reddening correction.* The Sun lies in the Local Bubble, a cavity in the interstellar '
    + 'medium that is nearly free of dust out to about 100 pc in most directions. Reddening of these stars is '
    + 'typically 0.02 mag or less in E(B-V), which dims G by about 0.05 mag or less and reddens BP - RP by less. A '
    + 'correction would rest on a 3D dust map whose own errors are of that size. Stars behind the few nearby dust '
    + 'clouds can be more reddened.',
  '**Parallax precision.** Distances and absolute magnitudes both come from `1000 / parallax`, which is biased once '
    + 'the parallax error exceeds about 20% of the parallax (a parallax over error below 5). A bound or sort on '
    + '`absolute_g_mag` is only as good as the parallax: at a parallax over error of 10, the parallax alone '
    + 'contributes 0.22 mag (one sigma). No star is left out for its parallax by default. `parallax_over_error_min` '
    + 'keeps only the stars whose parallax is at least that many times its error, and each result\'s '
    + '`absolute_g_mag.parallax_uncertainty` shows the parallax\'s share.',
  '**Coverage.** GCNS selected its stars by a probabilistic distance within 100 pc, so `1000 / parallax` reaches '
    + 'about 125 pc for some, and the volume beyond 100 pc is incomplete. Neither catalog is complete for the '
    + 'faintest objects, such as cool brown dwarfs.',
  '**Order.** By `sort`, then by catalog (`cns5` first) and row, a unique tie-breaker, so pages never overlap or '
    + 'skip. Stars without the sort value come last in either order.',
  '**Results.** Each star carries its Arcosmos object (once identity sync has linked one), its designations, '
    + 'position and parallax as published, its distance from the Sun, its planet count and its photometry. `source` '
    + 'is the catalog row the published values were read from.',
].join('\n\n')

export const searchStarsRoute = apiRoute({
  method: 'get',
  path: '/stars',
  operationId: 'searchStars',
  tags: ['Stars'],
  summary: 'Search nearby stars',
  description: DESCRIPTION,
  request: {
    query: z.object({
      distance_min: bound('distance_min', DISTANCE, '10 pc', 'Nearest distance from the Sun, `1000 / parallax`.'),
      distance_max: bound('distance_max', DISTANCE, '50 ly', 'Farthest distance from the Sun, `1000 / parallax`.'),
      g_mag_min: bound('g_mag_min', MAGNITUDE, '4 mag',
        'Lower bound on apparent Gaia G (`photometry.g_mag`): leaves out the stars brighter than it.'),
      g_mag_max: bound('g_mag_max', MAGNITUDE, '6 mag',
        'Upper bound on apparent Gaia G: leaves out the stars fainter than it, so `6 mag` keeps the stars at least as '
        + 'bright as G = 6.'),
      absolute_g_mag_min: bound('absolute_g_mag_min', MAGNITUDE, '4 mag',
        'Lower bound on the derived absolute G magnitude (`photometry.absolute_g_mag`): leaves out the stars more '
        + 'luminous than it.'),
      absolute_g_mag_max: bound('absolute_g_mag_max', MAGNITUDE, '5.5 mag',
        'Upper bound on the derived absolute G magnitude: leaves out the stars less luminous than it. The Sun\'s is '
        + 'about 4.7.'),
      bp_rp_min: bound('bp_rp_min', MAGNITUDE, '0.6 mag',
        'Lower bound on the derived color BP - RP (`photometry.bp_rp`): leaves out the stars bluer than it.'),
      bp_rp_max: bound('bp_rp_max', MAGNITUDE, '1 mag',
        'Upper bound on the derived color BP - RP: leaves out the stars redder than it. The Sun\'s is about 0.82.'),
      parallax_over_error_min: z.string()
        .max(64, POE_MESSAGE)
        .regex(/^\s*(\d+(\.\d*)?|\.\d+)\s*$/, POE_MESSAGE)
        .transform(Number)
        .optional()
        .openapi({
          description: 'Only stars whose parallax is at least this many times its error (`parallax / '
            + 'sigma_parallax`), a plain number. `10` keeps parallaxes known to 10%, for which `1000 / parallax` is '
            + 'close to unbiased and the parallax adds at most about 0.22 mag to the absolute magnitude\'s '
            + 'uncertainty. The Sun, with no parallax but an exact distance, always passes. Left out, no star is '
            + 'excluded for its parallax.',
          example: '10',
        }),
      has_planets: hasPlanetsParam('With `true`, only stars the NASA Exoplanet Archive lists planets for. Leave it out '
        + 'for every star.'),
      sort: z.enum(SORT_KEYS).default('distance').openapi({
        description: 'The order: `distance` from the Sun, `g_mag` (apparent G), `absolute_g_mag`, or `bp_rp`. Ties '
          + 'are broken by catalog and row.',
      }),
      order: z.enum(['asc', 'desc']).default('asc').openapi({
        description: '`asc` smallest value first: nearest, brightest or bluest. `desc` largest first. Stars without '
          + 'the value still come last.',
      }),
      limit: pageParams.limit,
      cursor: cursorParam('The previous page\'s `metadata.page.next_cursor`, to get the next page. Repeat the same '
        + 'filters, sort and order with it. Leave it out for the first page.'),
    }),
  },
  responses: {
    200: json(StarSearchResponseSchema, 'The stars that pass every filter, possibly none.'),
    400: json(InvalidRequestSchema, 'A parameter is invalid: a bound without a unit, a minimum above its maximum, '
      + 'or a cursor from another search.'),
    ...serverErrors,
  },
})

type SearchQuery = z.infer<typeof searchStarsRoute.request.query>

interface Bounds {
  min: Quantity | null
  max: Quantity | null
}

/** A search, parsed. Each sort key is also a bounded quantity. */
interface Search {
  bounds: Record<SortKey, Bounds>
  parallaxOverErrorMin: number | null
  hasPlanets: boolean
  sort: SortKey
  order: 'asc' | 'desc'
}

interface PageRow extends StarRow {
  g_mag: number | null
  g_mag_error: number | null
  bp_mag: number | null
  rp_mag: number | null
  bp_rp: number | null
  absolute_g_mag: number | null
  sort_value: number | null
  planet_count: number
  object_id: string | null
  canonical_name: string | null
  object_type: string | null
}

/** Where the next page starts: the last row's sort value, catalog and row, for one search. */
interface Cursor {
  search: string
  after: [value: number | null, catalog: 'cns5' | 'gcns', row: number]
}

export async function searchStars(sql: Sql, query: SearchQuery) {
  const search = parseSearch(query)
  const fingerprint = await searchFingerprint(search)
  const after = query.cursor ? decodeCursor(query.cursor, fingerprint) : null

  const where = conditions(sql, search)
  const filter = where.length ? sql`and`.join(where) : sql`true`
  const key = valueOf(sql, search.sort)
  const direction = search.order === 'desc' ? sql`desc` : sql`asc`
  // A planet filter joins the host stars into the scan; otherwise only the page's rows
  // are looked up, which keeps a broad search to one pass over the table.
  const hostKey = (t: string) => sql`hs.catalog_release_id = ${sql(t)}.catalog_release_id
    and hs.source_catalog_id = ${sql(t)}.source_catalog_id and hs.source_row = ${sql(t)}.source_row`

  const [rows, [{ total }]] = await Promise.all([
    sql<PageRow[]>`
      with ${hostStarsCte(sql)},
      page as (
        select ${STAR_COLUMNS(sql)}, n.source_release_id, n.g_mag, n.g_mag_error, n.bp_mag, n.rp_mag,
               ${valueOf(sql, 'bp_rp')} as bp_rp, ${valueOf(sql, 'absolute_g_mag')} as absolute_g_mag,
               ${key} as sort_value
               ${search.hasPlanets ? sql`, hs.planets as planet_count` : sql``}
        from nearby.stars n
        ${search.hasPlanets ? sql`join host_stars hs on ${hostKey('n')}` : sql``}
        where ${filter} ${after ? sql`and ${keyset(sql, search, key, after)}` : sql``}
        order by sort_value ${direction} nulls last, n.source_catalog_id, n.source_row
        limit ${query.limit + 1}
      )
      select p.*, ${search.hasPlanets ? sql`` : sql`coalesce(hs.planets, 0) as planet_count,`}
             rel.release_identifier as release,
             obj.id as object_id, obj.canonical_name, obj.object_type, obj.rank as link_rank
      from page p
      ${search.hasPlanets ? sql`` : sql`left join host_stars hs on ${hostKey('p')}`}
      left join catalog_releases rel on rel.id = p.source_release_id
      ${bestObjectJoin(sql)}
      order by p.sort_value ${direction} nulls last, p.source_catalog_id, p.source_row`,
    search.hasPlanets
      ? sql<{ total: number }[]>`
          with ${hostStarsCte(sql)}
          select count(*)::int as total from nearby.stars n join host_stars hs on ${hostKey('n')} where ${filter}`
      : sql<{ total: number }[]>`select count(*)::int as total from nearby.stars n where ${filter}`,
  ])

  const more = rows.length > query.limit
  const page = more ? rows.slice(0, query.limit) : rows
  const last = page.at(-1)
  const nextCursor = more && last
    ? encodeCursor({ search: fingerprint, after: [last.sort_value, last.source_catalog_id, last.source_row] })
    : null

  const data: Star[] = page.map((row) => ({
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
    distance_from_sun: distanceFromSun(row),
    planet_count: row.planet_count,
    photometry: photometry(row),
    source: source(row),
  }))

  return {
    data,
    query: echo(search),
    page: { limit: query.limit, total, next_cursor: nextCursor },
    catalogs: [
      'nearby-stars', ...page.map((r) => r.source_catalog_id),
      ...(page.some((r) => r.planet_count > 0) || search.hasPlanets ? ['nasa-exoplanet-archive'] : []),
      ...(page.some((r) => r.link_rank === 4) ? ['simbad'] : []),
    ],
  }
}

export const stars = createRouter()
  .openapi(searchStarsRoute, async (c) => {
    const sql = c.var.db()
    const result = await searchStars(sql, c.req.valid('query'))
    return c.json({
      data: result.data,
      metadata: {
        api_version: 'v1' as const,
        generated_at: new Date().toISOString(),
        query: result.query,
        page: result.page,
        catalogs: await catalogInfo(sql, result.catalogs),
      },
    }, 200)
  })

// --- Values ---------------------------------------------------------------------------

/**
 * Each sortable and bounded value, as a float8 expression on nearby.stars `n`, so a
 * result shows exactly the value its bounds and order compared.
 *
 * Postgres's log() of a float8 is base 10. The Sun has no parallax, so no absolute
 * magnitude. BP - RP is rounded to 1e-9 mag: the magnitudes are published to at most 7
 * decimals, so this is their exact decimal difference (checked on every row of the
 * current release), 1.4789 rather than float8's 1.4788999999999999, at no cost, where
 * numeric arithmetic would triple the scan.
 */
function valueOf(sql: Sql, key: SortKey): Fragment {
  switch (key) {
    case 'distance': return sql`n.distance_pc`
    case 'g_mag': return sql`n.g_mag`
    case 'absolute_g_mag': return sql`(case when n.parallax_mas > 0 then n.g_mag + 5 * log(n.parallax_mas) - 10 end)`
    case 'bp_rp': return sql`(round((n.bp_mag - n.rp_mag) * 1e9) / 1e9)`
  }
}

/** Published G, BP and RP, and the color and absolute magnitude derived from them. */
function photometry(row: PageRow): StarPhotometry {
  const published = (value: number | null, error: number | null) =>
    value === null ? null : { value, unit: 'mag' as const, uncertainty: symmetric(error) }
  // valueOf gives an absolute magnitude only with a positive parallax.
  const parallaxTerm = row.absolute_g_mag !== null && row.parallax_mas !== null && row.parallax_error_mas !== null
    ? FIVE_OVER_LN10 * row.parallax_error_mas / row.parallax_mas
    : null
  return {
    g_mag: published(row.g_mag, row.g_mag_error),
    bp_mag: published(row.bp_mag, null),
    rp_mag: published(row.rp_mag, null),
    bp_rp: row.bp_rp === null ? null : { value: row.bp_rp, unit: 'mag', uncertainty: null },
    absolute_g_mag: row.absolute_g_mag === null ? null : {
      value: row.absolute_g_mag,
      unit: 'mag',
      uncertainty: symmetric(parallaxTerm !== null && row.g_mag_error !== null ? Math.hypot(row.g_mag_error, parallaxTerm) : null),
      parallax_uncertainty: symmetric(parallaxTerm),
    },
  }
}

// --- Parsing --------------------------------------------------------------------------

function parseBounds(dim: Dimension, name: string, min?: string, max?: string): Bounds {
  const parse = (param: string, text: string | undefined) => {
    if (text === undefined) return null
    const q = parseQuantity(dim, text)
    if (!q) throw invalidQuery(param, `${param} must be a number and a unit (${unitList(dim)}).`) // validated already
    return q
  }
  const bounds = { min: parse(`${name}_min`, min), max: parse(`${name}_max`, max) }
  if (bounds.min && bounds.max && bounds.min.canonical > bounds.max.canonical) {
    throw invalidQuery(`${name}_min`, `${name}_min must not be greater than ${name}_max.`)
  }
  return bounds
}

function parseSearch(query: SearchQuery): Search {
  return {
    bounds: {
      distance: parseBounds(DISTANCE, 'distance', query.distance_min, query.distance_max),
      g_mag: parseBounds(MAGNITUDE, 'g_mag', query.g_mag_min, query.g_mag_max),
      absolute_g_mag: parseBounds(MAGNITUDE, 'absolute_g_mag', query.absolute_g_mag_min, query.absolute_g_mag_max),
      bp_rp: parseBounds(MAGNITUDE, 'bp_rp', query.bp_rp_min, query.bp_rp_max),
    },
    parallaxOverErrorMin: query.parallax_over_error_min ?? null,
    hasPlanets: query.has_planets === 'true',
    sort: query.sort,
    order: query.order,
  }
}

/** The search as metadata echoes it. */
function echo(search: Search): StarQuery {
  const b = search.bounds
  const distance = (q: Quantity | null) => q && echoQuantity(DISTANCE, q as Quantity<'pc' | 'ly'>)
  const magnitude = (q: Quantity | null) => q && echoQuantity(MAGNITUDE, q as Quantity<'mag'>)
  return {
    distance_min: distance(b.distance.min),
    distance_max: distance(b.distance.max),
    g_mag_min: magnitude(b.g_mag.min),
    g_mag_max: magnitude(b.g_mag.max),
    absolute_g_mag_min: magnitude(b.absolute_g_mag.min),
    absolute_g_mag_max: magnitude(b.absolute_g_mag.max),
    bp_rp_min: magnitude(b.bp_rp.min),
    bp_rp_max: magnitude(b.bp_rp.max),
    parallax_over_error_min: search.parallaxOverErrorMin,
    has_planets: search.hasPlanets,
    sort: search.sort,
    order: search.order,
  }
}

// --- SQL ------------------------------------------------------------------------------

/** The WHERE conditions for the search's bounds, on nearby.stars as `n`. A missing value fails them. */
function conditions(sql: Sql, search: Search): Fragment[] {
  const result: Fragment[] = []
  for (const key of SORT_KEYS) {
    const { min, max } = search.bounds[key]
    if (min) result.push(sql`${valueOf(sql, key)} >= ${min.canonical}::float8`)
    if (max) result.push(sql`${valueOf(sql, key)} <= ${max.canonical}::float8`)
  }
  if (search.parallaxOverErrorMin !== null) {
    // The Sun (distance 0) has no parallax, and an exact position.
    result.push(sql`(n.distance_pc = 0
      or n.parallax_mas / nullif(n.parallax_error_mas, 0) >= ${search.parallaxOverErrorMin}::float8)`)
  }
  return result
}

/** Rows after the cursor's, in the order: sort value (missing last), then catalog and row ascending. */
function keyset(sql: Sql, search: Search, key: Fragment, after: Cursor['after']): Fragment {
  const [value, catalog, row] = after
  const tie = sql`(n.source_catalog_id, n.source_row) > (${catalog}::text, ${row}::int)`
  if (value === null) return sql`(${key} is null and ${tie})`
  const beyond = search.order === 'desc' ? sql`<` : sql`>`
  return sql`(${key} ${beyond} ${value}::float8 or (${key} = ${value}::float8 and ${tie}) or ${key} is null)`
}

// --- Cursors --------------------------------------------------------------------------

/** Identifies a search, so a cursor can't be used with another one. Limit may change between pages. */
async function searchFingerprint(search: Search): Promise<string> {
  const spec = JSON.stringify({
    bounds: Object.fromEntries(SORT_KEYS.map((k) => [k, [search.bounds[k].min?.canonical ?? null, search.bounds[k].max?.canonical ?? null]])),
    parallax_over_error_min: search.parallaxOverErrorMin,
    has_planets: search.hasPlanets,
    sort: search.sort,
    order: search.order,
  })
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(spec))
  return base64url(new Uint8Array(hash).slice(0, 12))
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function encodeCursor(cursor: Cursor): string {
  return base64url(new TextEncoder().encode(JSON.stringify(cursor)))
}

function decodeCursor(text: string, fingerprint: string): Cursor['after'] {
  const invalid = () => invalidQuery('cursor', 'The cursor is not one this API issued.')
  let cursor: Cursor
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
    cursor = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))))
  } catch {
    throw invalid()
  }
  if (!cursor || typeof cursor !== 'object' || typeof cursor.search !== 'string' || !Array.isArray(cursor.after)
      || cursor.after.length !== 3) {
    throw invalid()
  }
  const [value, catalog, row] = cursor.after
  // Checked to the column types (float8, text, int4), so an edited cursor is a 400 rather than a SQL error.
  if ((value !== null && (typeof value !== 'number' || !Number.isFinite(value)))
      || (catalog !== 'cns5' && catalog !== 'gcns')
      || typeof row !== 'number' || !Number.isInteger(row) || row < 0 || row > 2_147_483_647) {
    throw invalid()
  }
  if (cursor.search !== fingerprint) {
    throw invalidQuery('cursor', 'The cursor belongs to a different search. Repeat the same filters, sort and order.')
  }
  return [value, catalog, row]
}
