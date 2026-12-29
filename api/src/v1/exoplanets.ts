// GET /api/v1/exoplanets
//
// A search over the planets Arcosmos hosts: the NASA Exoplanet Archive's Planetary
// Systems Composite Parameters table (nea.pscomppars), one row per confirmed planet. The
// table is small (about 6,500 rows), so a search is a scan of it with the filters below,
// then a keyset page in the requested order, with each row's Arcosmos objects joined in.
//
// To add a filter (such as a boolean habitability filter): declare its parameter in the
// route's query schema, its echo in ExoplanetQuerySchema, its condition in conditions(),
// and its value in searchFingerprint, so a cursor can't cross searches.
import { z } from '@hono/zod-openapi'
import type { Fragment } from 'postgres'
import type { Sql } from '../db.ts'
import { hostDistances } from './distances.ts'
import { ApiError } from './envelope.ts'
import {
  DISCOVERY_METHODS, ExoplanetSearchResponseSchema, MASS_BASES, SORT_KEYS,
  type DiscoveryMethod, type Exoplanet, type ExoplanetQuery, type MassBasis, type SortKey,
} from './exoplanets-schemas.ts'
import { columnsOf, measurementsFrom, recordTable, type RecordTable, type Row } from './measurements.ts'
import { catalogInfo } from './objects.ts'
import {
  DISTANCE, INSOLATION, PERIOD, PLANET_MASS, PLANET_RADIUS, TEMPERATURE,
  echoQuantity, parseQuantity, quantityParam, unitList, type Dimension, type Quantity,
} from './quantities.ts'
import { apiRoute, createRouter, cursorParam } from './router.ts'
import { InvalidRequestSchema, json, commonErrors, type Source } from './schemas.ts'

const ARCHIVE_ID = 'nasa-exoplanet-archive'
const MAX_LIMIT = 500
const LIMIT_MESSAGE = `limit must be a whole number from 1 to ${MAX_LIMIT}.`
const YEAR_MESSAGE = 'A discovery year must be a whole number from 1900 to 2100.'

// The archive spec /objects reads a planet with, and the system distance from its host
// spec, both read here from the planet's own row.
const PLANET = recordTable(ARCHIVE_ID, 'planet:')!.spec
const SYSTEM_DISTANCE: RecordTable = {
  table: PLANET.table,
  key: PLANET.key,
  quantities: recordTable(ARCHIVE_ID, 'host:')!.spec.quantities.filter((q) => q.quantity === 'distance'),
}
const COLUMNS = [...new Set([
  'pl_name', 'hostname', 'catalog_release_id', ...columnsOf(PLANET), ...columnsOf(SYSTEM_DISTANCE),
])]

/**
 * The quantities with range filters, and the archive column each compares. Every archive
 * column X comes with Xlim (1 an upper limit, -1 a lower limit) and X_reflink.
 */
const RANGES = {
  distance: { column: 'sy_dist' },
  radius: { column: 'pl_rade' },
  mass: { column: 'pl_bmasse' },
  orbital_period: { column: 'pl_orbper' },
  equilibrium_temperature: { column: 'pl_eqt' },
  insolation_flux: { column: 'pl_insol' },
} as const
type ArchiveRange = keyof typeof RANGES
/** Every quantity with range filters: the archive's columns, and the host's derived distance. */
type RangeName = ArchiveRange | 'host_distance'

/** How the archive marks a value it calculated itself (its reference links to pscp_calc.html). */
const CALCULATED_REFERENCE = '%refstr=CALCULATED_VALUE%'

/** A comma-separated list of these values. No regex flags: the OpenAPI document copies the pattern. */
function listPattern(values: readonly string[]): RegExp {
  const one = `(?:${[...values].sort((a, b) => b.length - a.length).join('|')})`
  return new RegExp(`^${one}(?:,${one})*$`)
}

function bound(name: string, dim: Dimension, example: string, description: string, note?: string) {
  return quantityParam(name, dim, example).openapi({
    description: `${description} A number and a unit: ${unitList(dim, true)}.${note ? ` ${note}` : ''}`,
  })
}

const JULIAN_YEAR = '`yr` is a Julian year, 365.25 days.'

const year = z.coerce.number<string>({ error: YEAR_MESSAGE }).int(YEAR_MESSAGE).min(1900, YEAR_MESSAGE).max(2100, YEAR_MESSAGE)

const HOST_DISTANCE =
  '**Two distances.** `distance_min`, `distance_max` and `sort=distance` use `system_distance`, the archive\'s '
  + '`sy_dist` as published. For most hosts that is a distance the TESS Input Catalog lists (Stassun et al. 2019), '
  + 'and for some it is far off: Lalande 21185 is at 5.68 pc there, where its parallax gives 2.55 pc. '
  + '`host_distance_min`, `host_distance_max` and `sort=host_distance` use `host_distance` instead, which the API '
  + 'derives for the host by the rule of an object\'s `derived` distance: the literature compilation\'s first '
  + 'usable parallax or distance, else SIMBAD\'s parallax, else the most precise other one, each at least 5 times its '
  + 'error, else the first distance published. To find the planets within a distance of the Sun, use '
  + '`host_distance_max`.\n\n'
  + '- *Which source.* Each planet\'s `host_distance` gives its `method` and the measurement it came from, in '
  + '`inputs`. Where no catalog has a usable parallax that is the archive\'s own `sy_dist`, with the method '
  + '`published_distance`, and the bounds compare that. A host with none of these has a null `host_distance`, which '
  + 'any `host_distance` bound leaves out and `sort=host_distance` puts last.\n'
  + '- *The host\'s own page.* It is the distance `GET /objects/{identifier}` gives the host in `derived`, wherever its '
  + '`inputs` name `simbad` or `literature`. Where they name another catalog, or `host_distance` is null, that '
  + 'route also considers Gaia DR4\'s parallax, which this search doesn\'t read, and may give a distance from it.'

const SEMANTICS =
  '**What a bound compares.** Each bound is compared with the value the archive publishes, its nominal value, '
  + 'inclusively: `_min` means at least, `_max` at most. Uncertainties are not considered, so a value 0.1 sigma '
  + 'outside a bound is left out.\n\n'
  + '- *Missing values.* A planet the archive has no value for is left out by any bound on that quantity.\n'
  + '- *Limits.* A value the archive gives as an upper or lower limit (the measurement\'s `limit`) matches only a '
  + 'bound it settles. An upper limit matches a `_max` it is at or below, and never a `_min`. A lower limit '
  + 'matches a `_min` it is at or above, and never a `_max`.\n'
  + '- *Mass.* `mass_min` and `mass_max` compare the archive\'s best mass (`pl_bmasse`), whichever kind it is: a '
  + 'true mass, M sin i (a minimum mass; the measurement\'s `quantity` is `minimum_mass`), or a mass the archive '
  + 'calculated from the radius with a mass-radius relation (about half of all planets). `mass_basis` limits '
  + 'which kinds count.\n'
  + '- *Calculated values.* Where no paper gives a value, the archive calculates some itself: masses from the '
  + 'radius, radii from the mass, equilibrium temperatures and insolation from the star. Their reference is '
  + '"Calculated Value". They match bounds unless `calculated=exclude`.'

export const searchExoplanetsRoute = apiRoute({
  method: 'get',
  path: '/exoplanets',
  operationId: 'searchExoplanets',
  tags: ['Exoplanets'],
  summary: 'Search exoplanets',
  description:
    'Searches the confirmed planets in the NASA Exoplanet Archive\'s Planetary Systems Composite Parameters '
    + 'table: one row per planet, each parameter from the reference the archive chose for it. Every filter is '
    + 'optional, and a planet must pass all that are given. Results come in pages, ordered by `sort`.\n\n'
    + '**Units.** A physical bound is a number and a unit, such as `50 ly` or `1.5 R_jup`; a bare number is a 400. '
    + 'Each bound is converted to the unit the archive publishes (pc, R_earth, M_earth, days, K, S_earth) with '
    + 'IAU nominal constants, and `metadata.query` echoes it as given and as converted.\n\n'
    + SEMANTICS + '\n\n'
    + HOST_DISTANCE + '\n\n'
    + '**Order.** By `sort`, then by name. Planets without a value for the sort key come last in either order. '
    + 'Limits sort by their value.\n\n'
    + '**Results.** Each planet carries its Arcosmos object and its host, the system\'s distance as the archive '
    + 'publishes it, the host\'s as the API derives it, and every '
    + 'measurement the archive publishes for it, in the shape `GET /objects/{identifier}` uses.',
  request: {
    query: z.object({
      distance_min: bound('distance_min', DISTANCE, '10 pc', 'Nearest system distance from the Sun (`sy_dist`).'),
      distance_max: bound('distance_max', DISTANCE, '50 ly', 'Farthest system distance from the Sun (`sy_dist`).'),
      host_distance_min: bound('host_distance_min', DISTANCE, '10 pc', 'Nearest derived distance of the host from the '
        + 'Sun (`host_distance`, see Two distances above).'),
      host_distance_max: bound('host_distance_max', DISTANCE, '50 ly', 'Farthest derived distance of the host from the '
        + 'Sun (`host_distance`, see Two distances above).'),
      radius_min: bound('radius_min', PLANET_RADIUS, '0.5 R_earth', 'Smallest planet radius (`pl_rade`).'),
      radius_max: bound('radius_max', PLANET_RADIUS, '1.6 R_earth', 'Largest planet radius (`pl_rade`).'),
      mass_min: bound('mass_min', PLANET_MASS, '0.1 M_earth', 'Smallest planet mass (`pl_bmasse`, see Mass above).'),
      mass_max: bound('mass_max', PLANET_MASS, '10 M_earth', 'Largest planet mass (`pl_bmasse`, see Mass above).'),
      mass_basis: z.string().max(200).regex(listPattern(Object.keys(MASS_BASES)),
        `mass_basis must be a comma-separated list of ${Object.keys(MASS_BASES).join(', ')}.`).optional().openapi({
        description: 'Only planets whose mass is of these kinds, comma-separated: `mass` a true mass (the archive\'s '
          + '`Mass`, or `Msin(i)/sin(i)`: M sin i divided by a separately measured sin i), `msini` a minimum mass '
          + 'M sin i, `mass_radius_relation` a mass the archive calculated from the radius. Planets with no mass are '
          + 'left out.',
        example: 'mass,msini',
      }),
      orbital_period_min: bound('orbital_period_min', PERIOD, '1 d', 'Shortest orbital period (`pl_orbper`).', JULIAN_YEAR),
      orbital_period_max: bound('orbital_period_max', PERIOD, '1 yr', 'Longest orbital period (`pl_orbper`).', JULIAN_YEAR),
      equilibrium_temperature_min: bound('equilibrium_temperature_min', TEMPERATURE, '200 K', 'Lowest equilibrium temperature (`pl_eqt`).'),
      equilibrium_temperature_max: bound('equilibrium_temperature_max', TEMPERATURE, '320 K', 'Highest equilibrium temperature (`pl_eqt`).'),
      insolation_flux_min: bound('insolation_flux_min', INSOLATION, '0.25 S_earth', 'Least insolation (`pl_insol`), relative to what Earth receives.'),
      insolation_flux_max: bound('insolation_flux_max', INSOLATION, '2 S_earth', 'Most insolation (`pl_insol`), relative to what Earth receives.'),
      discovery_method: z.string().max(500).regex(listPattern(Object.keys(DISCOVERY_METHODS)),
        `discovery_method must be a comma-separated list of ${Object.keys(DISCOVERY_METHODS).join(', ')}.`).optional().openapi({
        description: 'Only planets discovered by one of these methods, comma-separated (`discoverymethod`, in lower '
          + `case with underscores): ${Object.keys(DISCOVERY_METHODS).map((m) => `\`${m}\``).join(', ')}.`,
        example: 'transit,radial_velocity',
      }),
      discovery_year_min: year.optional().openapi({ description: 'Earliest discovery year (`disc_year`).' }),
      discovery_year_max: year.optional().openapi({ description: 'Latest discovery year (`disc_year`).' }),
      calculated: z.enum(['include', 'exclude']).default('include').openapi({
        description: 'With `exclude`, a value the archive calculated itself (see Calculated values above) never '
          + 'satisfies a range bound, as if the archive had none. It changes which planets match, not what each '
          + 'result contains.',
      }),
      sort: z.enum(SORT_KEYS).default('distance').openapi({
        description: 'The order: `distance` (`system_distance`), `host_distance` (the host\'s derived distance), `name` (the archive\'s name, by character code), or '
          + 'one of the quantities above, by its published value. Ties are broken by name.',
      }),
      order: z.enum(['asc', 'desc']).default('asc').openapi({
        description: '`asc` smallest first, `desc` largest first. Planets without a value still come last.',
      }),
      limit: z.coerce.number<string>({ error: LIMIT_MESSAGE }).int(LIMIT_MESSAGE).min(1, LIMIT_MESSAGE)
        .max(MAX_LIMIT, LIMIT_MESSAGE).default(100)
        .openapi({ description: 'Planets per page.' }),
      cursor: cursorParam('The previous page\'s `metadata.page.next_cursor`, to get the next page. Repeat the same '
        + 'filters and order with it. Leave it out for the first page.'),
    }),
  },
  responses: {
    200: json(ExoplanetSearchResponseSchema, 'The planets that pass every filter, possibly none.'),
    400: json(InvalidRequestSchema, 'A parameter is invalid: a bound without a unit, a minimum above its maximum, '
      + 'or a cursor from another search.'),
    ...commonErrors,
  },
})

type SearchQuery = z.infer<typeof searchExoplanetsRoute.request.query>

interface Bounds<U extends string> {
  min: Quantity<U> | null
  max: Quantity<U> | null
}

/** A search, parsed. */
interface Search {
  bounds: { [N in RangeName]: Bounds<string> }
  massBasis: MassBasis[] | null
  discoveryMethod: DiscoveryMethod[] | null
  year: { min: number | null; max: number | null }
  calculated: 'include' | 'exclude'
  sort: SortKey
  order: 'asc' | 'desc'
}

interface PageRow extends Row {
  pl_name: string
  hostname: string | null
  release: string | null
  sort_value: number | null
  planet_id: string | null
  planet_canonical_name: string | null
  planet_object_type: string | null
  host_id: string | null
  host_canonical_name: string | null
  host_object_type: string | null
  host_catalog: string | null
}

/** Where the next page starts: the last row's sort value and name, for one search. */
interface Cursor {
  search: string
  after: [value: number | null, name: string]
}

export async function searchExoplanets(sql: Sql, query: SearchQuery) {
  const search = parseSearch(query)
  const fingerprint = await searchFingerprint(search)
  const after = query.cursor ? decodeCursor(query.cursor, fingerprint) : null

  // Every host's derived distance when the search compares or sorts by it, else only the page's, below.
  const usesHosts = search.sort === 'host_distance' || search.bounds.host_distance.min || search.bounds.host_distance.max
  const everyHost = usesHosts ? await hostDistances(sql) : null
  const from = everyHost ? planetsWithHosts(sql, everyHost) : sql`${sql(PLANET.table)} p`

  const where = sql`and`.join(conditions(sql, search))
  const filter = where.length ? where : sql`true`
  const key = sortValue(sql, search.sort)
  const name = sql`p.pl_name collate "C"`

  const [rows, [{ total }]] = await Promise.all([
    sql<PageRow[]>`
      with page as (
        select ${sql(COLUMNS)}, ${key ?? sql`null::float8`} as sort_value
        from ${from}
        where ${filter} ${after ? sql`and ${keyset(sql, search, key, name, after)}` : sql``}
        order by ${orderBy(sql, search, key, name)}
        limit ${query.limit + 1}
      )
      select page.*, rel.release_identifier as release,
             planet.id as planet_id, planet.canonical_name as planet_canonical_name,
             planet.object_type as planet_object_type,
             host.id as host_id, host.canonical_name as host_canonical_name, host.object_type as host_object_type,
             host.catalog as host_catalog
      from page
      left join catalog_releases rel on rel.id = page.catalog_release_id
      left join lateral (
        select r.object_id as linked_id, o.id, o.canonical_name, o.object_type
        from object_catalog_records r
        join astronomical_objects m on m.id = r.object_id
        join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
        where r.catalog_id = ${ARCHIVE_ID} and r.record_key = 'planet:' || page.pl_name
      ) planet on true
      left join lateral (
        select o.id, o.canonical_name, o.object_type, x.source_catalog_id as catalog
        from object_relations x
        join astronomical_objects m on m.id = x.related_object_id
        join astronomical_objects o on o.id = coalesce(m.merged_into, m.id)
        where x.object_id in (planet.linked_id, planet.id) and x.relation = 'orbits'
        order by x.confidence desc, o.id
        limit 1
      ) host on true
      order by ${orderBy(sql, search, key && sql`page.sort_value`, sql`page.pl_name collate "C"`)}`,
    sql<{ total: number }[]>`select count(*)::int as total from ${from} where ${filter}`,
  ])

  const more = rows.length > query.limit
  const page = more ? rows.slice(0, query.limit) : rows
  const last = page.at(-1)
  const nextCursor = more && last ? encodeCursor({ search: fingerprint, after: [last.sort_value, last.pl_name] }) : null

  const distances = everyHost ?? await hostDistances(sql, page.flatMap((r) => (r.hostname === null ? [] : [r.hostname])))

  const data: Exoplanet[] = page.map((row) => {
    const source: Source = { catalog: ARCHIVE_ID, release: row.release, record: row.pl_name }
    return {
      name: row.pl_name,
      object: summary(row.planet_id, row.planet_canonical_name, row.planet_object_type),
      host: {
        name: row.hostname,
        object: summary(row.host_id, row.host_canonical_name, row.host_object_type),
      },
      system_distance: measurementsFrom(SYSTEM_DISTANCE, row, source)[0] ?? null,
      host_distance: (row.hostname === null ? null : distances.get(row.hostname)) ?? null,
      measurements: measurementsFrom(PLANET, row, source),
      source,
    }
  })

  return {
    data,
    query: echo(search, query),
    page: { limit: query.limit, total, next_cursor: nextCursor },
    catalogs: [
      ARCHIVE_ID,
      ...page.flatMap((r) => (r.host_catalog ? [r.host_catalog] : [])),
      ...data.flatMap((p) => p.host_distance?.inputs.map((m) => m.source.catalog) ?? []),
    ],
  }
}

export const exoplanets = createRouter()
  .openapi(searchExoplanetsRoute, async (c) => {
    const sql = c.var.db()
    const result = await searchExoplanets(sql, c.req.valid('query'))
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

// --- Parsing --------------------------------------------------------------------------

function parseBounds<U extends string>(dim: Dimension<string, U>, name: string, min?: string, max?: string): Bounds<U> {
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

function parseList<K extends string>(text: string | undefined): K[] | null {
  return text === undefined ? null : [...new Set(text.split(',') as K[])]
}

function parseSearch(query: SearchQuery): Search {
  const yearMin = query.discovery_year_min ?? null
  const yearMax = query.discovery_year_max ?? null
  if (yearMin !== null && yearMax !== null && yearMin > yearMax) {
    throw invalidQuery('discovery_year_min', 'discovery_year_min must not be greater than discovery_year_max.')
  }
  return {
    bounds: {
      distance: parseBounds(DISTANCE, 'distance', query.distance_min, query.distance_max),
      host_distance: parseBounds(DISTANCE, 'host_distance', query.host_distance_min, query.host_distance_max),
      radius: parseBounds(PLANET_RADIUS, 'radius', query.radius_min, query.radius_max),
      mass: parseBounds(PLANET_MASS, 'mass', query.mass_min, query.mass_max),
      orbital_period: parseBounds(PERIOD, 'orbital_period', query.orbital_period_min, query.orbital_period_max),
      equilibrium_temperature: parseBounds(TEMPERATURE, 'equilibrium_temperature',
        query.equilibrium_temperature_min, query.equilibrium_temperature_max),
      insolation_flux: parseBounds(INSOLATION, 'insolation_flux', query.insolation_flux_min, query.insolation_flux_max),
    },
    massBasis: parseList<MassBasis>(query.mass_basis),
    discoveryMethod: parseList<DiscoveryMethod>(query.discovery_method),
    year: { min: yearMin, max: yearMax },
    calculated: query.calculated,
    sort: query.sort,
    order: query.order,
  }
}

/** The search as metadata echoes it. */
function echo(search: Search, query: SearchQuery): ExoplanetQuery {
  const b = search.bounds
  const q = <C extends string, U extends string>(dim: Dimension<C, U>, value: Quantity<string> | null) =>
    value && echoQuantity(dim, value as Quantity<U>)
  return {
    distance_min: q(DISTANCE, b.distance.min),
    distance_max: q(DISTANCE, b.distance.max),
    host_distance_min: q(DISTANCE, b.host_distance.min),
    host_distance_max: q(DISTANCE, b.host_distance.max),
    radius_min: q(PLANET_RADIUS, b.radius.min),
    radius_max: q(PLANET_RADIUS, b.radius.max),
    mass_min: q(PLANET_MASS, b.mass.min),
    mass_max: q(PLANET_MASS, b.mass.max),
    mass_basis: search.massBasis,
    orbital_period_min: q(PERIOD, b.orbital_period.min),
    orbital_period_max: q(PERIOD, b.orbital_period.max),
    equilibrium_temperature_min: q(TEMPERATURE, b.equilibrium_temperature.min),
    equilibrium_temperature_max: q(TEMPERATURE, b.equilibrium_temperature.max),
    insolation_flux_min: q(INSOLATION, b.insolation_flux.min),
    insolation_flux_max: q(INSOLATION, b.insolation_flux.max),
    discovery_method: search.discoveryMethod,
    discovery_year_min: search.year.min,
    discovery_year_max: search.year.max,
    calculated: query.calculated,
    sort: query.sort,
    order: query.order,
  }
}

// --- SQL ------------------------------------------------------------------------------

/** nea.pscomppars as `p`, each planet with its host's derived distance in parsecs, as `h.host_distance`. */
function planetsWithHosts(sql: Sql, distances: Awaited<ReturnType<typeof hostDistances>>): Fragment {
  const known = [...distances].flatMap(([host, d]) => (d ? [{ host, pc: String(d.value) }] : []))
  return sql`${sql(PLANET.table)} p
    left join unnest(${known.map((k) => k.host)}::text[], ${known.map((k) => k.pc)}::text[]) k(host, pc) on k.host = p.hostname
    left join lateral (select k.pc::float8 as host_distance) h on true`
}

/** The WHERE conditions for the search's filters, on nea.pscomppars as `p` (planetsWithHosts for the host's distance). */
function conditions(sql: Sql, search: Search): Fragment[] {
  const result: Fragment[] = []
  for (const [name, { column }] of Object.entries(RANGES) as [ArchiveRange, (typeof RANGES)[ArchiveRange]][]) {
    const { min, max } = search.bounds[name]
    if (!min && !max) continue
    const value = sql(`p.${column}`)
    const limit = sql(`p.${column}lim`)
    // A missing value fails the comparison. A limit counts only for the bound it settles.
    if (min) result.push(sql`${value} >= ${min.canonical}::float8 and ${limit} is distinct from 1`)
    if (max) result.push(sql`${value} <= ${max.canonical}::float8 and ${limit} is distinct from -1`)
    if (search.calculated === 'exclude') {
      result.push(sql`coalesce(${sql(`p.${column}_reflink`)}, '') not like ${CALCULATED_REFERENCE}`)
    }
  }
  const { min: nearest, max: farthest } = search.bounds.host_distance
  if (nearest) result.push(sql`h.host_distance >= ${nearest.canonical}::float8`)
  if (farthest) result.push(sql`h.host_distance <= ${farthest.canonical}::float8`)
  if (search.massBasis) {
    result.push(sql`p.pl_bmassprov in ${sql(search.massBasis.flatMap((b) => MASS_BASES[b]))}`)
  }
  if (search.discoveryMethod) {
    result.push(sql`p.discoverymethod in ${sql(search.discoveryMethod.map((m) => DISCOVERY_METHODS[m]))}`)
  }
  if (search.year.min !== null) result.push(sql`p.disc_year >= ${search.year.min}::int`)
  if (search.year.max !== null) result.push(sql`p.disc_year <= ${search.year.max}::int`)
  return result
}

/** The sort key as a float8 expression on `p`; null when sorting by name alone. */
function sortValue(sql: Sql, sort: SortKey): Fragment | null {
  switch (sort) {
    case 'name': return null
    case 'discovery_year': return sql`p.disc_year::float8`
    case 'host_distance': return sql`h.host_distance`
    default: return sql`${sql(`p.${RANGES[sort].column}`)}::float8`
  }
}

/** Sort key, then name; planets without a sort value last in either direction. */
function orderBy(sql: Sql, search: Search, key: Fragment | null, name: Fragment): Fragment {
  const direction = search.order === 'desc' ? sql`desc` : sql`asc`
  return key ? sql`${key} ${direction} nulls last, ${name} asc` : sql`${name} ${direction}`
}

/** Rows after the cursor's, in orderBy's order. */
function keyset(sql: Sql, search: Search, key: Fragment | null, name: Fragment, after: Cursor['after']): Fragment {
  const [value, lastName] = after
  if (!key) return search.order === 'desc' ? sql`${name} < ${lastName}` : sql`${name} > ${lastName}`
  if (value === null) return sql`(${key} is null and ${name} > ${lastName})`
  const beyond = search.order === 'desc' ? sql`<` : sql`>`
  return sql`(${key} ${beyond} ${value}::float8 or (${key} = ${value}::float8 and ${name} > ${lastName}) or ${key} is null)`
}

function summary(id: string | null, canonicalName: string | null, objectType: string | null) {
  return id && canonicalName ? { id, canonical_name: canonicalName, object_type: objectType } : null
}

// --- Cursors --------------------------------------------------------------------------

/** Identifies a search, so a cursor can't be used with another one. Limit may change between pages. */
async function searchFingerprint(search: Search): Promise<string> {
  const spec = JSON.stringify({
    bounds: Object.fromEntries(Object.entries(search.bounds).map(([n, b]) => [n, [b.min?.canonical ?? null, b.max?.canonical ?? null]])),
    mass_basis: search.massBasis && [...search.massBasis].sort(),
    discovery_method: search.discoveryMethod && [...search.discoveryMethod].sort(),
    year: [search.year.min, search.year.max],
    calculated: search.calculated,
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
  let cursor: Cursor
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
    cursor = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))))
  } catch {
    throw invalidQuery('cursor', 'The cursor is not one this API issued.')
  }
  const [value, name] = Array.isArray(cursor?.after) ? cursor.after : []
  // Checked to the column types, so an edited cursor is a 400 rather than a SQL error.
  if ((value !== null && (typeof value !== 'number' || !Number.isFinite(value)))
      || typeof name !== 'string' || name.length > 200 || name.includes('\u0000') || !name.isWellFormed()
      || typeof cursor.search !== 'string') {
    throw invalidQuery('cursor', 'The cursor is not one this API issued.')
  }
  if (cursor.search !== fingerprint) {
    throw invalidQuery('cursor', 'The cursor belongs to a different search. Repeat the same filters, sort and order.')
  }
  return [value, name]
}

function invalidQuery(path: string, message: string) {
  return new ApiError(400, 'invalid_request', message, { target: 'query', issues: [{ path, message }] })
}
