// GET /api/v1/exoplanets/candidates, /exoplanets/candidates/{id}, and
// GET /api/v1/objects/{identifier}/exoplanet-candidates
//
// Gaia DR4's exoplanet candidates, as `pnpm ingest gaia-dr4-candidates` loads them into the
// gaia_dr4_candidates schema: ESA's list (gaia_exoplanet_candidates), one row per candidate,
// the DR4 solutions behind each (orbits, masses, transits, ESA's validation), and each
// candidate's source as our DR4 build holds it (`hosts`).
//
// A candidate is never an object of its own, and never one of /exoplanets' planets. Its host
// is: the object GET /objects/{identifier} resolves the source's Gaia DR4 designation to,
// which is the stored object the source's DR3 counterpart names, else the DR4 source itself
// (gaiaDr4Outcome in objects.ts). Here that is worked out for a whole page at once, from
// the hosts table, without reading the Gaia tiles.
import { z } from '@hono/zod-openapi'
import type { Fragment } from 'postgres'
import type { Sql } from '../db.ts'
import type { Row as GaiaRow } from '../gaia/catalog.ts'
import {
  CANDIDATE_METHODS, CANDIDATE_SORT_KEYS, CandidateResponseSchema, CandidateSearchResponseSchema,
  ObjectCandidatesResponseSchema,
  type CandidateMethod, type CandidateQuery, type CandidateSortKey, type ExoplanetCandidate,
} from './candidates-schemas.ts'
import { ApiError } from './envelope.ts'
import {
  DR3_NEIGHBOURHOOD, DR4_EPOCH, GAIA_DR4, type GaiaMatch, SAME_SOURCE_DR3_COLUMNS, SAME_SOURCE_ID_AND_POSITION,
  gaiaDesignation, gaiaDesignationId, gaiaDr4Designation, gaiaDr4Measurements, gaiaDr4SourceOfObjectId,
  gaiaDr4Summary, gaiaDr4Type, gaiaPosition, gaiaSourceOfObjectId, published, sameSourceByPosition,
} from './gaia-objects.ts'
import {
  CANDIDATE_RECORD_TABLES, GAIA_DR4_CANDIDATES, candidateRecordKey, columnsOf, measurementsFrom, num, text, type Row,
} from './measurements.ts'
import { catalogInfo, objectSummary, resolveObject, storedOutcomes } from './objects.ts'
import { DISTANCE, echoQuantity, parseQuantity, quantityParam, unitList, type Quantity } from './quantities.ts'
import { apiRoute, createRouter, cursorParam, resolutionCatalogs } from './router.ts'
import {
  AmbiguousSchema, IdentifierSchema, InvalidRequestSchema, NotFoundSchema, UnknownIdentifierSchema, commonErrors, json,
  type Measurement, type ObjectSummary, type Source,
} from './schemas.ts'

const SCHEMA = 'gaia_dr4_candidates'
const LIST = `${SCHEMA}.gaia_exoplanet_candidates`
const HOSTS = `${SCHEMA}.hosts`

/** The tables a candidate's solutions come from, in the order they're listed. */
const SOLUTION_TABLES = [
  'nss_two_body_orbit', 'nss_two_body_orbit_supp', 'nss_multiple_orbits', 'nss_multiple_orbits_supp',
  'vari_planetary_transit',
] as const
/** Of those, the orbits, whose parallax can stand in for gaia_source's. */
const ORBIT_TABLES = SOLUTION_TABLES.slice(0, 4)
const MASS_TABLES = ['nss_masses', 'nss_masses_supp'] as const
/** ESA's validation tables, each with the sample and tier columns it has. */
const VALIDATION_TABLES = {
  nss_orbital_alternative_validation_criteria_k1_a0: ['strict_sample', 'gold_sample', 'tier', 'white_dwarf_candidate'],
  nss_orbital_alternative_validation_criteria_k1_a23: [],
  nss_orbital_alternative_validation_criteria_k2_a0: ['strict_sample'],
} as const satisfies Record<string, readonly string[]>
type ValidationTable = keyof typeof VALIDATION_TABLES
const PART_TABLES = [...SOLUTION_TABLES, ...MASS_TABLES, ...Object.keys(VALIDATION_TABLES) as ValidationTable[]]

/** A candidate id as ESA writes it. No regex flags: the OpenAPI document copies the pattern. */
const CANDIDATE_ID = /^Gaia-(ASOI|TROI|RVOI)-[0-9]+$/
/** The same, written loosely: any case, and the number without its leading zeros. */
const LOOSE_ID = /^\s*gaia[-\s]?(asoi|troi|rvoi)[-\s]?0*([0-9]{1,9})\s*$/i

const MAX_LIMIT = 200
const LIMIT_MESSAGE = `limit must be a whole number from 1 to ${MAX_LIMIT}.`

function listPattern(values: readonly string[]): RegExp {
  const one = `(?:${[...values].sort((a, b) => b.length - a.length).join('|')})`
  return new RegExp(`^${one}(?:,${one})*$`)
}

const DISTANCE_RULE =
  '**Distance.** `distance_max` and `sort=distance` use the host\'s parallax as published, with no zero-point '
  + 'correction: gaia_source\'s, else that of the first solution in `solution_types` that has one, since ESA leaves '
  + 'gaia_source\'s parallax empty for many sources with an orbital solution. The distance is 1000 / parallax in '
  + 'parsecs. A candidate with neither, or a parallax of zero or less, has no distance: `distance_max` leaves it '
  + 'out and `sort=distance` puts it last. Each candidate\'s `parallax` is the value used.'

const CANDIDATE_DESCRIPTION =
  'Gaia DR4 lists 9,595 exoplanet candidates (Gaia Collaboration, Sozzetti et al. 2026): companions Gaia found '
  + 'by the wobble of their star (Gaia-ASOI, astrometry), by a transit in its photometry (Gaia-TROI) or by its '
  + 'radial velocity (Gaia-RVOI), and the Gaia DR3 candidates carried over. Each comes with the DR4 solutions it '
  + 'rests on, as published: orbits, masses, transit periods and ESA\'s validation.\n\n'
  + '**Candidates, not planets.** None is an object of its own, and none is listed by `GET /exoplanets` or '
  + '`GET /objects/{identifier}/planets`. Most masses are of companions that may be brown dwarfs or low-mass '
  + 'stars: `masses` gives ESA\'s probabilities that the companion is below 20 and 80 Jupiter masses. ESA\'s '
  + '`comments` mark candidates it found to be false positives (`REJECTED`, `SPURIOUS`, `SB2`, ...) or wants '
  + 'reviewed; they are in `flags`.\n\n'
  + '**Hosts.** `host` is the object `GET /objects/{identifier}` resolves the source\'s Gaia DR4 designation '
  + 'to: the stored object its Gaia DR3 counterpart names, else the DR4 source as an object of its own.'

export const searchCandidatesRoute = apiRoute({
  method: 'get',
  path: '/exoplanets/candidates',
  operationId: 'searchExoplanetCandidates',
  tags: ['Exoplanets'],
  summary: 'Search Gaia DR4 exoplanet candidates',
  description:
    CANDIDATE_DESCRIPTION + '\n\n'
    + '**Filters.** Every filter is optional, and a candidate must pass all that are given. Results come in '
    + 'pages, ordered by `sort`.\n\n'
    + DISTANCE_RULE,
  request: {
    query: z.object({
      method: z.string().max(100).regex(listPattern(Object.keys(CANDIDATE_METHODS)),
        `method must be a comma-separated list of ${Object.keys(CANDIDATE_METHODS).join(', ')}.`).optional().openapi({
        description: 'Only candidates found by one of these methods, comma-separated: `astrometry` (Gaia-ASOI), '
          + '`transit` (Gaia-TROI), `radial_velocity` (Gaia-RVOI).',
        example: 'astrometry',
      }),
      flagged: z.enum(['include', 'exclude']).default('include').openapi({
        description: 'With `exclude`, candidates ESA\'s comments flag (see `flags`: false positives, and those it '
          + 'wants reviewed) are left out.',
      }),
      confirmed: z.enum(['include', 'exclude', 'only']).default('include').openapi({
        description: '`only` the candidates since confirmed (`confirmed_as`, such as Gaia-4), `exclude` the others.',
      }),
      distance_max: quantityParam('distance_max', DISTANCE, '50 pc').openapi({
        description: `Farthest host distance (see Distance above). A number and a unit: ${unitList(DISTANCE, true)}.`,
      }),
      sort: z.enum(CANDIDATE_SORT_KEYS).default('id').openapi({
        description: 'The order: `id`, ESA\'s candidate id by character code (by method, then number), or '
          + '`distance`. Ties are broken by id.',
      }),
      order: z.enum(['asc', 'desc']).default('asc').openapi({
        description: '`asc` smallest first, `desc` largest first. Candidates without a distance still come last.',
      }),
      limit: z.coerce.number<string>({ error: LIMIT_MESSAGE }).int(LIMIT_MESSAGE).min(1, LIMIT_MESSAGE)
        .max(MAX_LIMIT, LIMIT_MESSAGE).default(50)
        .openapi({ description: 'Candidates per page.' }),
      cursor: cursorParam('The previous page\'s `metadata.page.next_cursor`, to get the next page. Repeat the same '
        + 'filters and order with it. Leave it out for the first page.'),
    }),
  },
  responses: {
    200: json(CandidateSearchResponseSchema, 'The candidates that pass every filter, possibly none.'),
    400: json(InvalidRequestSchema, 'A parameter is invalid: a distance without a unit, an unknown method, or a '
      + 'cursor from another search.'),
    ...commonErrors,
  },
})

export const getCandidateRoute = apiRoute({
  method: 'get',
  path: '/exoplanets/candidates/{id}',
  operationId: 'getExoplanetCandidate',
  tags: ['Exoplanets'],
  summary: 'Look up a Gaia DR4 exoplanet candidate',
  description: 'One of Gaia DR4\'s exoplanet candidates, by ESA\'s id, with the solutions it rests on and its host.\n\n'
    + CANDIDATE_DESCRIPTION + '\n\n'
    + '**Ids.** As ESA writes them (`Gaia-ASOI-00012`), in any case, and with or without the leading zeros '
    + '(`gaia-asoi-12`).',
  request: {
    params: z.object({
      id: z.string().min(1).max(40).openapi({ description: 'The candidate id.', example: 'Gaia-ASOI-00012' }),
    }),
  },
  responses: {
    200: json(CandidateResponseSchema, 'The candidate.'),
    400: json(InvalidRequestSchema, 'The id is blank or too long, or a query parameter was given: the route takes none.'),
    404: json(NotFoundSchema, 'No candidate has the id.'),
    ...commonErrors,
  },
})

export const listObjectCandidatesRoute = apiRoute({
  method: 'get',
  path: '/objects/{identifier}/exoplanet-candidates',
  operationId: 'listObjectExoplanetCandidates',
  tags: ['Objects'],
  summary: 'List the Gaia DR4 exoplanet candidates an object hosts',
  description:
    'Resolves the identifier as `GET /objects/{identifier}` does, then returns Gaia DR4\'s exoplanet candidates '
    + 'whose host is that object, ordered by id: those whose source is the object\'s Gaia DR4 source, or the DR4 '
    + 'counterpart of a Gaia DR3 source it lists. Candidates are not planets: `GET /objects/{identifier}/planets` '
    + 'never lists them. An object with none, a planet included, returns an empty list.',
  request: {
    params: z.object({
      identifier: IdentifierSchema.openapi({ description: 'The host: a name, designation or object id.', example: 'HD 81040' }),
    }),
  },
  responses: {
    200: json(ObjectCandidatesResponseSchema, 'The candidates, possibly none.'),
    300: json(AmbiguousSchema, 'The identifier names several objects equally well. `details.candidates` lists them.'),
    400: json(InvalidRequestSchema, 'The identifier is blank, longer than 200 characters, or has control characters.'),
    404: json(UnknownIdentifierSchema, 'No object is known by the identifier.'),
    ...commonErrors,
  },
})

type SearchQuery = z.infer<typeof searchCandidatesRoute.request.query>

/** A search, parsed. */
interface Search {
  method: CandidateMethod[] | null
  flagged: 'include' | 'exclude'
  confirmed: 'include' | 'exclude' | 'only'
  distanceMax: Quantity<string> | null
  sort: CandidateSortKey
  order: 'asc' | 'desc'
}

/** A candidate's row of the list, with its host's ids and the parallax its distance uses. */
interface ListRow {
  id: string
  candidate_source_id: string
  gaia_confirmed_id: string | null
  known_system: string | null
  origin: string | null
  solution_type: string | null
  comments: string | null
  host_source_id: string | null
  parallax: number | null
  parallax_error: number | null
  /** The solution table the parallax came from; null for gaia_source's (or none). */
  parallax_table: string | null
  parallax_solution_type: string | null
  distance_pc: number | null
}

/**
 * A host's row: our DR4 build's columns, with its ids as text (PostgreSQL's bigints), and for
 * a host ESA gives no DR3 counterpart, the DR3 source of its own number
 * (`same_number_dr3_<column>`, absent from a release loaded before they were added).
 */
type HostRow = GaiaRow & {
  source_id: string
  dr3_source_id: string | null
  same_number_dr3_ra?: number | null
  same_number_dr3_renumbered_to?: string | null
}

/**
 * The Gaia DR3 source a host is, as GET /objects finds it (dr3Of): ESA's dr3_source_id, else
 * the DR3 source of its own number, where the ingest found one, the links give it to no other
 * DR4 source, and it is the host by position and brightness (sameSourceByPosition).
 */
function hostDr3(host: HostRow): GaiaMatch | null {
  if (host.dr3_source_id !== null) return { source: BigInt(host.dr3_source_id), by: DR3_NEIGHBOURHOOD }
  if (host.same_number_dr3_ra == null || host.same_number_dr3_renumbered_to != null) return null
  const dr3 = Object.fromEntries(SAME_SOURCE_DR3_COLUMNS.map((c) => [c, host[`same_number_dr3_${c}`]]))
  return sameSourceByPosition(host, dr3) ? { source: BigInt(host.source_id), by: SAME_SOURCE_ID_AND_POSITION } : null
}

interface Cursor {
  search: string
  after: [value: number | null, id: string]
}

// --- SQL ------------------------------------------------------------------------------

/**
 * The candidates (`c`, with their hosts as `h`) that `where` keeps, each with its host's
 * ids and the parallax its distance uses: gaia_source's, else the parallax of the first of
 * the candidate's solution types an orbit table has one for (the main table before its
 * supplement).
 */
function listed(sql: Sql, where: Fragment = sql`true`): Fragment {
  const orbits = sql` union all `.join(ORBIT_TABLES.map((table, rank) => sql`
    select o.parallax, o.parallax_error, ${table}::text as from_table, o.solution_type, ${rank}::int as table_rank
    from ${sql(`${SCHEMA}.${table}`)} o where o.source_id = h.source_id`))
  return sql`
    select c.gaia_candidate_id as id, c.source_id::text as candidate_source_id, c.gaia_confirmed_id,
           c.known_system, c.origin, c.solution_type, c.comments, h.source_id::text as host_source_id,
           px.parallax, px.parallax_error, px.from_table as parallax_table, px.solution_type as parallax_solution_type,
           case when px.parallax > 0 then 1000 / px.parallax::float8 end as distance_pc
    from ${sql(LIST)} c
    left join ${sql(HOSTS)} h on h.candidate_source_id = c.source_id
    left join lateral (
      select p.parallax, p.parallax_error, p.from_table, p.solution_type from (
        select h.parallax, h.parallax_error, null::text as from_table, null::text as solution_type,
               0 as type_rank, 0 as table_rank
        where h.parallax is not null
        union all
        select o.parallax, o.parallax_error, o.from_table, o.solution_type,
               array_position(string_to_array(c.solution_type, ';'), o.solution_type), o.table_rank
        from (${orbits}) o
        where o.parallax is not null and o.solution_type = any(string_to_array(c.solution_type, ';'))
      ) p
      order by p.type_rank, p.table_rank
      limit 1
    ) px on true
    where ${where}`
}

/** The WHERE conditions for the search's filters, on the listed rows as `l`. */
function conditions(sql: Sql, search: Search): Fragment[] {
  const result: Fragment[] = []
  if (search.method) {
    result.push(sql`left(l.id, 10) in ${sql(search.method.map((m) => CANDIDATE_METHODS[m]))}`)
  }
  if (search.flagged === 'exclude') {
    result.push(sql`not exists (
      select from unnest(string_to_array(coalesce(l.comments, ''), ';')) w(word)
      where btrim(w.word) <> '' and btrim(w.word) !~ ${CANDIDATE_ID.source})`)
  }
  if (search.confirmed === 'exclude') result.push(sql`l.gaia_confirmed_id is null`)
  if (search.confirmed === 'only') result.push(sql`l.gaia_confirmed_id is not null`)
  if (search.distanceMax) result.push(sql`l.distance_pc <= ${search.distanceMax.canonical}::float8`)
  return result
}

function orderBy(sql: Sql, search: Search, key: Fragment | null, id: Fragment): Fragment {
  const direction = search.order === 'desc' ? sql`desc` : sql`asc`
  return key ? sql`${key} ${direction} nulls last, ${id} asc` : sql`${id} ${direction}`
}

function keyset(sql: Sql, search: Search, key: Fragment | null, id: Fragment, after: Cursor['after']): Fragment {
  const [value, lastId] = after
  if (!key) return search.order === 'desc' ? sql`${id} < ${lastId}` : sql`${id} > ${lastId}`
  if (value === null) return sql`(${key} is null and ${id} > ${lastId})`
  const beyond = search.order === 'desc' ? sql`<` : sql`>`
  return sql`(${key} ${beyond} ${value}::float8 or (${key} = ${value}::float8 and ${id} > ${lastId}) or ${key} is null)`
}

/** The host rows of some sources, by DR4 source id. */
async function hostRows(sql: Sql, sourceIds: string[]): Promise<Map<string, HostRow>> {
  if (sourceIds.length === 0) return new Map()
  // Read with fetch_types off, PostgreSQL's bigints come back as text (db.ts).
  const rows = await sql<HostRow[]>`select * from ${sql(HOSTS)} where source_id in ${sql(sourceIds)}`
  return new Map(rows.map((r) => [r.source_id, r]))
}

/** Each table's rows about some sources, in the table's order. */
async function partRows(sql: Sql, sourceIds: string[]): Promise<Map<string, Row[]>> {
  const byTable = new Map<string, Row[]>()
  if (sourceIds.length === 0) return byTable
  await Promise.all(PART_TABLES.map(async (table) => {
    const spec = CANDIDATE_RECORD_TABLES[table]
    const extra: readonly string[] = table in VALIDATION_TABLES ? VALIDATION_TABLES[table as ValidationTable] : []
    const columns = [...new Set([...columnsOf(spec), ...extra])].filter((c) => c !== 'source_id')
    const order = spec.order ? sql`${sql(spec.order)}, source_row` : sql`source_row`
    byTable.set(table, await sql<Row[]>`
      select source_id::text as source_id ${columns.length ? sql`, ${sql(columns)}` : sql``}
      from ${sql(spec.table)} where source_id in ${sql(sourceIds)}
      order by source_id, ${order}`)
  }))
  return byTable
}

// --- Hosts ----------------------------------------------------------------------------

interface Host {
  object: ObjectSummary
  /** The catalog whose identifier linked the source to a stored object, if one did. */
  catalog: string | null
  /** The source's Gaia DR3 counterpart (hostDr3). */
  dr3: GaiaMatch | null
}

/**
 * Each host's object, by DR4 source id, as gaiaDr4Outcome resolves a DR4 designation: the
 * stored object the source's DR3 counterpart (hostDr3) names, else the DR4 source itself,
 * typed from its class columns.
 */
async function hostObjects(sql: Sql, hosts: Map<string, HostRow>): Promise<Map<string, Host>> {
  const linked = [...hosts.values()].flatMap((host) => {
    const dr3 = hostDr3(host)
    return dr3 === null ? [] : [{ host, dr3 }]
  })
  const outcomes = await storedOutcomes(sql, linked.map(({ dr3 }) => gaiaDesignation(dr3.source)))
  const stored = new Map(linked.map(({ host, dr3 }, i) => [host.source_id, { dr3, outcome: outcomes[i] }]))
  const result = new Map<string, Host>()
  for (const host of hosts.values()) {
    const { dr3 = null, outcome = undefined } = stored.get(host.source_id) ?? {}
    result.set(host.source_id, outcome?.status === 'resolved'
      ? {
          object: outcome.object,
          catalog: outcome.resolution.method === 'identifier' ? outcome.resolution.source_catalog : null,
          dr3,
        }
      : { object: gaiaDr4Summary(BigInt(host.source_id), gaiaDr4Type(host)), catalog: null, dr3 })
  }
  return result
}

// --- Assembly -------------------------------------------------------------------------

const words = (value: string | null) => (value ?? '').split(';').map((w) => w.trim()).filter(Boolean)

function methodOf(id: string): CandidateMethod {
  const entry = Object.entries(CANDIDATE_METHODS).find(([, prefix]) => id.startsWith(prefix))
  return (entry?.[0] ?? 'astrometry') as CandidateMethod // the ingest checks every id has a prefix
}

interface Releases {
  candidates: string | null
  dr4: string | null
}

/** The parallax a candidate's distance uses, as a measurement naming where it came from. */
function parallaxOf(row: ListRow, releases: Releases): Measurement | null {
  const value = num(row.parallax)
  if (value === null || row.host_source_id === null) return null
  const error = num(row.parallax_error)
  const fromSolution = row.parallax_table !== null
  return {
    quantity: 'parallax',
    value: published(value),
    unit: 'mas',
    uncertainty: error === null ? null : { kind: 'symmetric', value: published(error) },
    ...(fromSolution && row.parallax_solution_type ? { basis: row.parallax_solution_type } : {}),
    note: fromSolution
      ? 'ESA gives no parallax in gaia_source for this source: this is its orbital solution\'s, fitted with the '
        + 'orbit. As published, with no zero-point correction.'
      : 'gaia_source\'s parallax, as published, with no zero-point correction.',
    source: fromSolution
      ? { catalog: GAIA_DR4_CANDIDATES, release: releases.candidates, record: candidateRecordKey(row.parallax_table!, row.host_source_id) }
      : { catalog: GAIA_DR4, release: releases.dr4, record: row.host_source_id },
  }
}

interface Loaded {
  hosts: Map<string, HostRow>
  objects: Map<string, Host>
  parts: Map<string, Row[]>
  releases: Releases
}

function candidateOf(row: ListRow, loaded: Loaded): ExoplanetCandidate {
  const { releases } = loaded
  const sourceId = row.host_source_id
  const host = sourceId === null ? undefined : loaded.hosts.get(sourceId)
  const dr3 = sourceId === null ? null : loaded.objects.get(sourceId)?.dr3 ?? null
  const of = (table: string) => (sourceId === null ? [] : (loaded.parts.get(table) ?? []).filter((r) => r.source_id === sourceId))
  const sourceFor = (table: string): Source =>
    ({ catalog: GAIA_DR4_CANDIDATES, release: releases.candidates, record: candidateRecordKey(table, sourceId!) })
  const dr4Source: Source = { catalog: GAIA_DR4, release: releases.dr4, record: sourceId ?? row.candidate_source_id }
  const comments = words(row.comments)

  return {
    id: row.id,
    method: methodOf(row.id),
    confirmed_as: row.gaia_confirmed_id,
    known_system: row.known_system,
    selected_by: words(row.origin),
    solution_types: words(row.solution_type),
    flags: comments.filter((w) => !CANDIDATE_ID.test(w)),
    related_candidates: comments.filter((w) => CANDIDATE_ID.test(w)),
    comments: row.comments,
    host: sourceId === null ? null : loaded.objects.get(sourceId)?.object ?? null,
    gaia_source: {
      designation: gaiaDr4Designation(BigInt(sourceId ?? row.candidate_source_id)),
      dr3_designation: dr3 === null ? null : gaiaDesignation(dr3.source),
      dr3_matched_by: dr3?.by ?? null,
      position: host ? gaiaPosition(host, { catalog: GAIA_DR4, release: releases.dr4 }, DR4_EPOCH) : null,
      measurements: host ? gaiaDr4Measurements(host, dr4Source) : [],
    },
    parallax: parallaxOf(row, releases),
    solutions: SOLUTION_TABLES.flatMap((table) => of(table).map((r) => ({
      table,
      solution_type: text(r.solution_type),
      measurements: measurementsFrom(CANDIDATE_RECORD_TABLES[table], r, sourceFor(table)),
      source: sourceFor(table),
    }))),
    masses: MASS_TABLES.flatMap((table) => of(table).map((r) => ({
      combination_method: text(r.combination_method),
      measurements: measurementsFrom(CANDIDATE_RECORD_TABLES[table], r, sourceFor(table)),
      source: sourceFor(table),
    }))),
    validation: (Object.keys(VALIDATION_TABLES) as ValidationTable[]).flatMap((table) => of(table).map((r) => ({
      table,
      solution_type: text(r.solution_type),
      strict_sample: typeof r.strict_sample === 'boolean' ? r.strict_sample : null,
      gold_sample: typeof r.gold_sample === 'boolean' ? r.gold_sample : null,
      tier: text(r.tier),
      white_dwarf_candidate: typeof r.white_dwarf_candidate === 'boolean' ? r.white_dwarf_candidate : null,
      measurements: measurementsFrom(CANDIDATE_RECORD_TABLES[table], r, sourceFor(table)),
      source: sourceFor(table),
    }))),
    source: { catalog: GAIA_DR4_CANDIDATES, release: releases.candidates, record: row.id },
  }
}

/** What the candidates need beyond their rows: hosts, their objects, solutions and releases. */
async function load(sql: Sql, rows: ListRow[]): Promise<Loaded & { catalogs: string[] }> {
  const sources = [...new Set(rows.flatMap((r) => (r.host_source_id === null ? [] : [r.host_source_id])))]
  const [hosts, parts, info] = await Promise.all([
    hostRows(sql, sources),
    partRows(sql, sources),
    catalogInfo(sql, [GAIA_DR4_CANDIDATES, GAIA_DR4]),
  ])
  const objects = await hostObjects(sql, hosts)
  const releaseOf = (id: string) => info.find((c) => c.id === id)?.release ?? null
  return {
    hosts, parts, objects,
    releases: { candidates: releaseOf(GAIA_DR4_CANDIDATES), dr4: releaseOf(GAIA_DR4) },
    catalogs: [GAIA_DR4_CANDIDATES, GAIA_DR4, ...[...objects.values()].flatMap((h) => (h.catalog ? [h.catalog] : []))],
  }
}

// --- The routes' work -----------------------------------------------------------------

export async function searchCandidates(sql: Sql, query: SearchQuery) {
  const search = parseSearch(query)
  const fingerprint = await searchFingerprint(search)
  const after = query.cursor ? decodeCursor(query.cursor, fingerprint) : null

  const where = sql`and`.join(conditions(sql, search))
  const filter = where.length ? where : sql`true`
  const key = search.sort === 'distance' ? sql`l.distance_pc` : null
  const id = sql`l.id collate "C"`

  const [rows, [{ total }]] = await Promise.all([
    sql<ListRow[]>`
      select l.* from (${listed(sql)}) l
      where ${filter} ${after ? sql`and ${keyset(sql, search, key, id, after)}` : sql``}
      order by ${orderBy(sql, search, key, id)}
      limit ${query.limit + 1}`,
    sql<{ total: number }[]>`select count(*)::int as total from (${listed(sql)}) l where ${filter}`,
  ])

  const more = rows.length > query.limit
  const page = more ? rows.slice(0, query.limit) : rows
  const last = page.at(-1)
  const nextCursor = more && last
    ? encodeCursor({ search: fingerprint, after: [search.sort === 'distance' ? last.distance_pc : null, last.id] })
    : null

  const loaded = await load(sql, page)
  return {
    data: page.map((row) => candidateOf(row, loaded)),
    query: echo(search),
    page: { limit: query.limit, total, next_cursor: nextCursor },
    catalogs: loaded.catalogs,
  }
}

/** ESA's form of a candidate id written loosely, or null if it can't be one. */
export function candidateId(text: string): string | null {
  const match = LOOSE_ID.exec(text)
  return match ? `Gaia-${match[1].toUpperCase()}-${match[2].padStart(5, '0')}` : null
}

export async function getCandidate(sql: Sql, requested: string) {
  const id = candidateId(requested)
  const rows = id === null ? [] : await sql<ListRow[]>`${listed(sql, sql`c.gaia_candidate_id = ${id}`)}`
  if (rows.length === 0) {
    throw new ApiError(404, 'not_found', `No Gaia DR4 exoplanet candidate has id "${requested}". Ids look like `
      + 'Gaia-ASOI-00012, Gaia-TROI-00014 or Gaia-RVOI-00002.')
  }
  const loaded = await load(sql, rows)
  return { data: candidateOf(rows[0], loaded), catalogs: loaded.catalogs }
}

/**
 * The candidates whose host is an object: those of its DR4 source, for a DR4 source's
 * computed id; else those whose source is the DR4 counterpart of a Gaia DR3 source the
 * object lists (ESA's, or the same number by position), or for a renumbered DR3 candidate
 * that DR3 id, kept where the host resolves back to the object.
 */
export async function loadObjectCandidates(sql: Sql, objectId: string) {
  const dr4 = gaiaDr4SourceOfObjectId(objectId)
  let match: Fragment
  if (dr4 !== null) {
    match = sql`h.source_id = ${String(dr4)}`
  } else {
    const dr3Computed = gaiaSourceOfObjectId(objectId)
    const dr3 = dr3Computed !== null ? [String(dr3Computed)] : (await sql<{ identifier: string }[]>`
      select i.identifier from object_identifiers i
      where i.object_id = ${objectId} and i.namespace = 'gaia_dr3'
      union
      select simbad_display_name(s.id) from object_catalog_records r
      -- The case keeps the cast away from other catalogs' keys ('host:...').
      join simbad.ident s on s.oidref = case when r.catalog_id = 'simbad' then r.record_key::bigint end
      where r.object_id = ${objectId} and r.catalog_id = 'simbad' and s.namespace = 'gaia_dr3'`)
      .flatMap((r) => {
        const sourceId = gaiaDesignationId(r.identifier)
        return sourceId === null ? [] : [String(sourceId)]
      })
    if (dr3.length === 0) return { data: [], catalogs: [] }
    match = sql`(c.source_id in ${sql(dr3)} or h.dr3_source_id in ${sql(dr3)})`
  }
  const rows = await sql<ListRow[]>`
    select l.* from (${listed(sql, match)}) l order by l.id collate "C"`
  const loaded = await load(sql, rows)
  const mine = rows.filter((r) => r.host_source_id !== null && loaded.objects.get(r.host_source_id)?.object.id === objectId)
  return {
    data: mine.map((row) => candidateOf(row, loaded)),
    catalogs: mine.length ? loaded.catalogs : [],
  }
}

export const candidates = createRouter()
  .openapi(searchCandidatesRoute, async (c) => {
    const sql = c.var.db()
    const result = await searchCandidates(sql, c.req.valid('query'))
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
  .openapi(getCandidateRoute, async (c) => {
    const sql = c.var.db()
    const result = await getCandidate(sql, c.req.valid('param').id)
    return c.json({
      data: result.data,
      metadata: {
        api_version: 'v1' as const,
        generated_at: new Date().toISOString(),
        catalogs: await catalogInfo(sql, result.catalogs),
      },
    }, 200)
  })
  .openapi(listObjectCandidatesRoute, async (c) => {
    const sql = c.var.db()
    const { id, resolution } = await resolveObject(sql, c.req.valid('param').identifier)
    const [target, result] = await Promise.all([objectSummary(sql, id), loadObjectCandidates(sql, id)])
    return c.json({
      data: result.data,
      metadata: {
        api_version: 'v1' as const,
        generated_at: new Date().toISOString(),
        resolution,
        target,
        catalogs: await catalogInfo(sql, [...resolutionCatalogs(resolution), ...result.catalogs]),
      },
    }, 200)
  })

// --- Parsing --------------------------------------------------------------------------

function parseSearch(query: SearchQuery): Search {
  let distanceMax: Quantity<string> | null = null
  if (query.distance_max !== undefined) {
    distanceMax = parseQuantity(DISTANCE, query.distance_max)
    if (!distanceMax) {
      throw invalidQuery('distance_max', `distance_max must be a number and a unit (${unitList(DISTANCE)}).`)
    }
  }
  return {
    method: query.method === undefined ? null : [...new Set(query.method.split(',') as CandidateMethod[])],
    flagged: query.flagged,
    confirmed: query.confirmed,
    distanceMax,
    sort: query.sort,
    order: query.order,
  }
}

function echo(search: Search): CandidateQuery {
  return {
    method: search.method,
    flagged: search.flagged,
    confirmed: search.confirmed,
    distance_max: search.distanceMax && echoQuantity(DISTANCE, search.distanceMax as Quantity<'pc' | 'ly'>),
    sort: search.sort,
    order: search.order,
  }
}

// --- Cursors --------------------------------------------------------------------------

/** Identifies a search, so a cursor can't be used with another one. Limit may change between pages. */
async function searchFingerprint(search: Search): Promise<string> {
  const spec = JSON.stringify({
    method: search.method && [...search.method].sort(),
    flagged: search.flagged,
    confirmed: search.confirmed,
    distance_max: search.distanceMax?.canonical ?? null,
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
  const [value, id] = Array.isArray(cursor?.after) ? cursor.after : []
  // Checked to the column types, so an edited cursor is a 400 rather than a SQL error.
  if ((value !== null && (typeof value !== 'number' || !Number.isFinite(value)))
      || typeof id !== 'string' || !CANDIDATE_ID.test(id) || typeof cursor.search !== 'string') {
    throw invalidQuery('cursor', 'The cursor is not one this API issued.')
  }
  if (cursor.search !== fingerprint) {
    throw invalidQuery('cursor', 'The cursor belongs to a different search. Repeat the same filters, sort and order.')
  }
  return [value, id]
}

function invalidQuery(path: string, message: string) {
  return new ApiError(400, 'invalid_request', message, { target: 'query', issues: [{ path, message }] })
}
