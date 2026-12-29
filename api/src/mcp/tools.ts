// The MCP tools: ten, each one route of the public API (two choose between a route around
// an object and one around a point). A tool's answer is a summary of the route's (compact.ts)
// unless the caller asks for `detail: "full"`, which gives the route's answer as sent.
//
// The tools follow the API's v1 compatibility policy (VERSIONING in v1/index.ts): a tool or
// a parameter may be added, never removed, renamed or given another meaning. A summary may
// gain fields, never lose them. Their parameters are the routes' own, under the routes' names,
// and a contract test holds each to its route (test/contract/mcp.test.ts).
import type { CallToolResult, McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { DISCOVERY_METHODS, MASS_BASES, SORT_KEYS as EXOPLANET_SORT_KEYS } from '../v1/exoplanets-schemas.ts'
import type { ExoplanetSearchResponse } from '../v1/exoplanets-schemas.ts'
import type { MatchEntry } from '../v1/match.ts'
import type { ResolveEntry } from '../v1/resolve.ts'
import type {
  CatalogInfo, DistanceBetweenResponseSchema, NearbyResponse, ObjectResponse, PointNearbyResponseSchema,
} from '../v1/schemas.ts'
import { SORT_KEYS as STAR_SORT_KEYS, type Star } from '../v1/stars-schemas.ts'
import type { ObjectConeResponseSchema, SkyConeResponseSchema } from '../v1/cone.ts'
import { type Api, type ApiAnswer, segment } from './call.ts'
import {
  compactCatalog, compactConeMatch, compactDistance, compactErrorDetails, compactExoplanet, compactMatchEntry,
  compactObject, compactResolution, compactResolveEntry, compactStar, objectSummary, systemSummary,
} from './compact.ts'

type PointNearbyResponse = z.infer<typeof PointNearbyResponseSchema>
type DistanceBetweenResponse = z.infer<typeof DistanceBetweenResponseSchema>
type ConeResponse = z.infer<typeof ObjectConeResponseSchema> | z.infer<typeof SkyConeResponseSchema>

/** The most rows a list tool returns at once. The routes allow more; a model rarely needs them. */
export const MAX_ROWS = 100
/** Rows a list tool returns when the caller doesn't say. */
export const DEFAULT_ROWS = 20
/**
 * The most text one answer may be, about 40,000 tokens. A larger one is refused with a
 * suggestion to ask for less, rather than filling the client's context.
 */
export const MAX_TEXT = 150_000

/** Every tool reads public data and changes nothing. */
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const

// --- Parameters, shared ------------------------------------------------------------------

const identifier = (what: string) => z.string().min(1).max(1000).describe(
  `${what}: a name ("Betelgeuse", "TRAPPIST-1 e"), a designation ("HIP 70890", "M 31", `
  + '"Gaia DR3 5853498713190525696") or an Arcosmos object id.',
)

const detail = z.enum(['summary', 'full']).default('summary').describe(
  '`summary` (the default): the answer in fewer words. `full`: the API\'s own answer, several times longer.',
)

const limit = z.number().int().min(1).max(MAX_ROWS).default(DEFAULT_ROWS)
  .describe(`How many results to return, 1 to ${MAX_ROWS}; ${DEFAULT_ROWS} when left out.`)

const cursor = z.string().min(1).max(2000).optional().describe(
  'For the next page: the `next_cursor` of the previous answer. Send the same other parameters with it.',
)

const ra = z.number().min(0).lt(360).describe('Right ascension, ICRS, in decimal degrees: 0 up to 360.')
const dec = z.number().min(-90).max(90).describe('Declination, ICRS, in decimal degrees: -90 to 90.')

/** A bound written as a number and a unit, as the route takes it. */
function bound(description: string, units: string, example: string) {
  return z.string().max(64).optional().describe(`${description} A number and a unit (${units}), such as "${example}".`)
}

const DISTANCE_UNITS = 'pc or ly'
const MAGNITUDE_UNITS = 'mag; may be negative'

// --- Results ------------------------------------------------------------------------------

/** An answer as the tool's result: JSON, without spaces, as one text block. */
function answer(value: unknown): CallToolResult {
  const text = JSON.stringify(value)
  if (text.length > MAX_TEXT) {
    return failure(
      `The answer is ${Math.round(text.length / 1000)} KB, more than the ${MAX_TEXT / 1000} KB a tool returns. `
      + 'Ask for fewer results (limit), or the summary (detail: "summary").',
    )
  }
  return { content: [{ type: 'text', text }] }
}

function failure(message: string, extra?: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify({ error: { message, ...extra } }) }], isError: true }
}

/** An API error as the tool's result: its code and message, and details in fewer words. */
function apiFailure(failed: Extract<ApiAnswer<unknown>, { ok: false }>): CallToolResult {
  const { code, message, details } = failed.error
  return {
    content: [{
      type: 'text',
      text: JSON.stringify({
        error: { status: failed.status, code, message, details: compactErrorDetails(details), retry_after: failed.retryAfter },
      }),
    }],
    isError: true,
  }
}

/** The answer of a route: in full, or summarized by `summarize`. */
async function reply<T>(call: Promise<ApiAnswer<T>>, full: boolean, summarize: (body: T) => unknown): Promise<CallToolResult> {
  const result = await call
  if (!result.ok) return apiFailure(result)
  return answer(full ? result.body : summarize(result.body))
}

interface Page {
  limit: number
  total: number | null
  next_cursor: string | null
}

/** A list's paging, as summaries give it. */
function paging(page: Page) {
  return { total: page.total, next_cursor: page.next_cursor }
}

/** The echo of a query, without the parameters that weren't given. */
function given(query: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(query).filter(([, v]) => v !== null && v !== undefined))
}

/** The catalogs a list drew on. */
function catalogs(list: CatalogInfo[]) {
  return list.map(compactCatalog)
}

// --- The tools ----------------------------------------------------------------------------

/**
 * Registers the tools on a server. `api(tool)` is the API as that tool's calls reach it.
 */
export function registerTools(server: McpServer, api: (tool: string) => Api): void {
  server.registerTool('resolve_names', {
    title: 'Resolve names',
    description:
      'Find which astronomical objects up to 100 names, designations or object ids refer to, in one call. '
      + 'Each gets its own status, in the order sent: `resolved` (the object\'s id, canonical name, type and '
      + 'position), `ambiguous` (candidates to choose from by id), `not_found` (suggested names, for a misspelling) '
      + 'or `invalid`. Use it to turn a list of names into object ids, or to check spellings. Costs one request '
      + 'per 10 names.',
    inputSchema: z.object({
      names: z.array(z.string().min(1).max(1000)).min(1).max(100)
        .describe('The names, designations or object ids, 1 to 100.'),
      detail,
    }),
    annotations: READ_ONLY,
  }, async ({ names, detail }) => reply(
    api('resolve_names').post<{ data: ResolveEntry[]; metadata: { counts: Record<string, number> } }>(
      '/objects/resolve', { identifiers: names },
    ),
    detail === 'full',
    (body) => ({ results: body.data.map(compactResolveEntry), counts: body.metadata.counts }),
  ))

  server.registerTool('get_object', {
    title: 'Get an object',
    description:
      'Everything Arcosmos holds about one astronomical object (a star, planet, galaxy, cluster, nebula…): its '
      + 'canonical name and type, position, identifiers, related objects (the planets a star hosts, the star a '
      + 'planet orbits), values the API derives (such as a star\'s radius from its angular diameter and parallax, '
      + 'with the method and inputs), and the values each catalog publishes (SIMBAD, the NASA Exoplanet Archive, '
      + 'Gaia DR3 and DR4, Hipparcos, CNS5, GCNS, JMDC, JSDC and others), each with its unit, uncertainty and '
      + 'paper. The summary gives one value of each quantity, by catalog: SIMBAD\'s first, then the archive\'s, '
      + 'CNS5\'s, JMDC\'s and GCNS\'s; `others` counts the values left out. Pass `quantities` for every catalog\'s '
      + 'values of those quantities. Quantities ending in `_estimated` are Gaia DR4 model estimates, not '
      + 'measurements. A name several objects share is an error listing the candidates, to ask for by id.',
    inputSchema: z.object({
      identifier: identifier('The object'),
      quantities: z.array(z.string().min(1).max(100)).max(50).optional().describe(
        'Quantities to give every value of, from every catalog, such as ["parallax", "radius"], in place of one value '
        + 'of each quantity. The answer lists the quantities the object has.',
      ),
      detail,
    }),
    annotations: READ_ONLY,
  }, async ({ identifier, quantities, detail }) => reply(
    api('get_object').get<ObjectResponse>(`/objects/${segment(identifier)}`),
    detail === 'full',
    (body) => objectSummary(body, quantities),
  ))

  server.registerTool('get_system', {
    title: 'Get a star system',
    description:
      'A star system in one call: the system (for a multiple star), each of its stars with its values, and the '
      + 'planets that orbit each star or the system as a whole, with orbital period, semi-major axis, radius, mass, '
      + 'equilibrium temperature and more, as the NASA Exoplanet Archive publishes them. Give a star, a system or a '
      + 'planet (its host\'s system is given). The Sun gives the Solar System\'s planets. Anything that is not a '
      + 'star or a system of them (a galaxy, a cluster) is an error, `not_a_system`.',
    inputSchema: z.object({ identifier: identifier('A star, system or planet'), detail }),
    annotations: READ_ONLY,
  }, async ({ identifier, detail }) => reply(
    api('get_system').get<Parameters<typeof systemSummary>[0]>(`/objects/${segment(identifier)}/system`),
    detail === 'full',
    systemSummary,
  ))

  server.registerTool('search_exoplanets', {
    title: 'Search exoplanets',
    description:
      'Search the confirmed planets of the NASA Exoplanet Archive (one row per planet, its values from the '
      + 'reference the archive chose) by distance, radius, mass, orbital period, equilibrium temperature, insolation '
      + 'and discovery. A planet must pass every bound given. A bound compares the published value, inclusively, '
      + 'regardless of its uncertainty; a planet without the value is left out, and an upper or lower limit '
      + 'matches only a bound it settles. The archive calculates some values itself where no paper gives one '
      + '(reference "Calculated Value"): masses from radii, radii from masses, temperatures and insolation; '
      + '`calculated: "exclude"` keeps those from matching. To find planets near the Sun use `host_distance_max`: it '
      + 'compares the host star\'s distance as Arcosmos derives it, from its best parallax, where `distance_max` compares '
      + 'the archive\'s own, which is far off for some hosts. Sorted (nearest first unless `sort` says otherwise) '
      + 'and paged: send `next_cursor` back as `cursor` for more.',
    inputSchema: z.object({
      distance_min: bound('Nearest system distance from the Sun, as the archive lists it.', DISTANCE_UNITS, '10 pc'),
      distance_max: bound('Farthest system distance from the Sun, as the archive lists it.', DISTANCE_UNITS, '50 ly'),
      host_distance_min: bound('Nearest distance of the host star from the Sun, derived.', DISTANCE_UNITS, '10 pc'),
      host_distance_max: bound('Farthest distance of the host star from the Sun, derived.', DISTANCE_UNITS, '50 ly'),
      radius_min: bound('Smallest planet radius.', 'R_earth or R_jup', '0.5 R_earth'),
      radius_max: bound('Largest planet radius.', 'R_earth or R_jup', '1.6 R_earth'),
      mass_min: bound('Smallest planet mass: the archive\'s best mass, a true mass, M sin i, or one calculated '
        + 'from the radius (see mass_basis).', 'M_earth or M_jup', '0.1 M_earth'),
      mass_max: bound('Largest planet mass (see mass_min).', 'M_earth or M_jup', '10 M_earth'),
      mass_basis: z.array(z.enum(Object.keys(MASS_BASES) as [string, ...string[]])).min(1).optional().describe(
        'Only planets whose mass is of these kinds: `mass` a true mass, `msini` a minimum mass M sin i, '
        + '`mass_radius_relation` a mass the archive calculated from the radius.',
      ),
      orbital_period_min: bound('Shortest orbital period.', 'd, h or yr', '1 d'),
      orbital_period_max: bound('Longest orbital period.', 'd, h or yr', '1 yr'),
      equilibrium_temperature_min: bound('Lowest equilibrium temperature.', 'K', '200 K'),
      equilibrium_temperature_max: bound('Highest equilibrium temperature.', 'K', '320 K'),
      insolation_flux_min: bound('Least insolation, relative to what Earth receives.', 'S_earth', '0.25 S_earth'),
      insolation_flux_max: bound('Most insolation, relative to what Earth receives.', 'S_earth', '2 S_earth'),
      discovery_method: z.array(z.enum(Object.keys(DISCOVERY_METHODS) as [string, ...string[]])).min(1).optional()
        .describe('Only planets discovered by one of these methods.'),
      discovery_year_min: z.number().int().min(1900).max(2100).optional().describe('Earliest discovery year.'),
      discovery_year_max: z.number().int().min(1900).max(2100).optional().describe('Latest discovery year.'),
      calculated: z.enum(['include', 'exclude']).optional().describe(
        '`exclude`: a value the archive calculated itself never satisfies a bound. Default `include`.',
      ),
      sort: z.enum(EXOPLANET_SORT_KEYS).optional().describe('The order; `distance` (the archive\'s) when left out, or '
        + '`host_distance`. Ties by name.'),
      order: z.enum(['asc', 'desc']).optional().describe('`asc` (the default) smallest first, `desc` largest first. '
        + 'Planets without the value come last either way.'),
      limit,
      cursor,
      detail,
    }),
    annotations: READ_ONLY,
  }, async ({ detail, limit, mass_basis, discovery_method, ...query }) => reply(
    api('search_exoplanets').get<ExoplanetSearchResponse>('/exoplanets', {
      ...query,
      mass_basis: mass_basis?.join(','),
      discovery_method: discovery_method?.join(','),
      limit,
    }),
    detail === 'full',
    (body) => ({
      planets: body.data.map(compactExoplanet),
      page: paging(body.metadata.page),
      query: given(body.metadata.query),
      catalogs: catalogs(body.metadata.catalogs),
    }),
  ))

  server.registerTool('search_stars', {
    title: 'Search nearby stars',
    description:
      'Search the stars within about 100 pc of the Sun (the CNS5 and GCNS catalogs, about 330,000 stars, from '
      + 'Gaia), by distance from the Sun, apparent and absolute Gaia G magnitude, BP − RP color, parallax '
      + 'precision and whether the NASA Exoplanet Archive lists planets for them. Distances are 1000 / parallax; '
      + 'absolute magnitudes and colors are derived from Gaia\'s, without extinction. Sorted (nearest first unless '
      + '`sort` says otherwise) and paged: send `next_cursor` back as `cursor` for more.',
    inputSchema: z.object({
      distance_min: bound('Nearest distance from the Sun.', DISTANCE_UNITS, '10 pc'),
      distance_max: bound('Farthest distance from the Sun.', DISTANCE_UNITS, '50 ly'),
      g_mag_min: bound('Leaves out stars brighter than this apparent Gaia G.', MAGNITUDE_UNITS, '4 mag'),
      g_mag_max: bound('Leaves out stars fainter than this apparent Gaia G.', MAGNITUDE_UNITS, '6 mag'),
      absolute_g_mag_min: bound('Leaves out stars more luminous than this absolute G.', MAGNITUDE_UNITS, '4 mag'),
      absolute_g_mag_max: bound('Leaves out stars less luminous than this absolute G (the Sun\'s is about 4.7).',
        MAGNITUDE_UNITS, '5.5 mag'),
      bp_rp_min: bound('Leaves out stars bluer than this BP − RP.', MAGNITUDE_UNITS, '0.6 mag'),
      bp_rp_max: bound('Leaves out stars redder than this BP − RP (the Sun\'s is about 0.82).', MAGNITUDE_UNITS, '1 mag'),
      parallax_over_error_min: z.number().min(0).optional().describe(
        'Only stars whose parallax is at least this many times its error; 10 keeps parallaxes known to 10%.',
      ),
      has_planets: z.boolean().optional().describe('true: only stars the NASA Exoplanet Archive lists planets for.'),
      sort: z.enum(STAR_SORT_KEYS).optional().describe('The order; `distance` when left out.'),
      order: z.enum(['asc', 'desc']).optional().describe('`asc` (the default): nearest, brightest or bluest first.'),
      limit,
      cursor,
      detail,
    }),
    annotations: READ_ONLY,
  }, async ({ detail, has_planets, ...query }) => reply(
    api('search_stars').get<{ data: Star[]; metadata: { page: Page; query: Record<string, unknown>; catalogs: CatalogInfo[] } }>(
      '/stars', { ...query, has_planets: has_planets ? 'true' : undefined },
    ),
    detail === 'full',
    (body) => ({
      stars: body.data.map(compactStar),
      page: paging(body.metadata.page),
      query: given(body.metadata.query),
      catalogs: catalogs(body.metadata.catalogs),
    }),
  ))

  server.registerTool('stars_near', {
    title: 'Stars near an object or a point',
    description:
      'The stars within a radius in space (a sphere, not a patch of sky) of an object or of a point given by '
      + 'its coordinates and distance from the Sun, nearest first, from the nearby-stars catalogs (CNS5 and '
      + 'GCNS, out to about 100 pc). Each comes with its distance from the center and from the Sun. Give either '
      + '`identifier`, or `ra`, `dec` and `distance`. A planet stands for its host star. An object beyond the '
      + 'catalogs is an error, `outside_coverage`.',
    inputSchema: z.object({
      identifier: identifier('The center, an object').optional(),
      ra: ra.optional(),
      dec: dec.optional(),
      distance: z.string().max(64).optional()
        .describe('With ra and dec: the point\'s distance from the Sun, a number and pc or ly, at most 1000 pc.'),
      radius: z.string().min(1).max(64).describe('How far to search: a number and pc or ly, at most 100 pc, such as "10 ly".'),
      has_planets: z.boolean().optional().describe('true: only stars the NASA Exoplanet Archive lists planets for.'),
      limit,
      cursor,
      detail,
    }),
    annotations: READ_ONLY,
  }, async ({ identifier, ra, dec, distance, radius, has_planets, limit, cursor, detail }) => {
    const point = ra !== undefined || dec !== undefined || distance !== undefined
    if (identifier === undefined ? !(ra !== undefined && dec !== undefined && distance !== undefined) : point) {
      return failure('Give either identifier, or ra, dec and distance.')
    }
    const query = { radius, has_planets: has_planets ? 'true' : undefined, limit, cursor }
    const call = identifier !== undefined
      ? api('stars_near').get<NearbyResponse | PointNearbyResponse>(`/objects/${segment(identifier)}/nearby`, query)
      : api('stars_near').get<NearbyResponse | PointNearbyResponse>('/sky/nearby', { ra, dec, distance, ...query })
    return reply(call, detail === 'full', (body) => {
      const { center } = body.metadata
      return {
        center: {
          ...('object' in center ? { ...compactObject(center.object), via: center.via } : {}),
          ra: center.position?.ra,
          dec: center.position?.dec,
          distance_from_sun: compactDistance(center.distance_from_sun),
        },
        resolution: 'resolution' in body.metadata ? compactResolution(body.metadata.resolution) : undefined,
        coverage: body.metadata.coverage,
        stars: body.data.map(compactStar),
        page: paging(body.metadata.page),
        catalogs: catalogs(body.metadata.catalogs),
      }
    })
  })

  server.registerTool('distance_between', {
    title: 'Distance between two stars',
    description:
      'The distance in space between two stars of the nearby-stars catalogs (within about 100 pc of the Sun), '
      + 'with its uncertainty, from their positions and parallaxes. A planet stands for its host star.',
    inputSchema: z.object({ from: identifier('One star'), to: identifier('The other star'), detail }),
    annotations: READ_ONLY,
  }, async ({ from, to, detail }) => reply(
    api('distance_between').get<DistanceBetweenResponse>(`/objects/${segment(from)}/distance/${segment(to)}`),
    detail === 'full',
    (body) => ({
      distance: compactDistance(body.data.distance),
      from: end(body.data.from),
      to: end(body.data.to),
      resolution: { from: compactResolution(body.metadata.resolution.from), to: compactResolution(body.metadata.resolution.to) },
      catalogs: catalogs(body.metadata.catalogs),
    }),
  ))

  server.registerTool('cone_search', {
    title: 'Objects in a patch of sky',
    description:
      'The objects within an angle on the sky of a point or of an object, nearest first: every object with a '
      + 'position (SIMBAD\'s and the hosted catalogs\'), with its angular separation. Give either `identifier` or '
      + '`ra` and `dec`. Positions are as published (mostly J2000), not moved by proper motion. Paged: send '
      + '`next_cursor` back as `cursor` for more.',
    inputSchema: z.object({
      identifier: identifier('The center, an object').optional(),
      ra: ra.optional(),
      dec: dec.optional(),
      radius: z.string().min(1).max(64).describe('The cone\'s radius: a number and arcsec, arcmin or deg, at most 1 deg, such as "30 arcsec".'),
      limit,
      cursor,
      detail,
    }),
    annotations: READ_ONLY,
  }, async ({ identifier, ra, dec, radius, limit, cursor, detail }) => {
    const point = ra !== undefined || dec !== undefined
    if (identifier === undefined ? !(ra !== undefined && dec !== undefined) : point) {
      return failure('Give either identifier, or ra and dec.')
    }
    const query = { radius, limit, cursor }
    const call = identifier !== undefined
      ? api('cone_search').get<ConeResponse>(`/objects/${segment(identifier)}/cone`, query)
      : api('cone_search').get<ConeResponse>('/sky/cone', { ra, dec, ...query })
    return reply(call, detail === 'full', (body) => {
      const { center } = body.metadata
      return {
        center: { ra: center.ra, dec: center.dec, epoch: 'epoch' in center ? center.epoch : undefined },
        target: 'target' in body.metadata ? compactObject(body.metadata.target) : undefined,
        resolution: 'resolution' in body.metadata ? compactResolution(body.metadata.resolution) : undefined,
        objects: body.data.map(compactConeMatch),
        page: paging(body.metadata.page),
        catalogs: catalogs(body.metadata.catalogs),
      }
    })
  })

  server.registerTool('cross_match', {
    title: 'Cross-match positions',
    description:
      'Which known objects lie near each of up to 100 positions, nearest first: each position gets `matched` '
      + '(the total within the radius and the nearest), `unmatched` or `invalid`, in the order sent. Positions '
      + 'are ICRS; give each its epoch (a Julian year, 1900 to 2100) when it isn\'t J2000, and each candidate is '
      + 'moved there by its proper motion, parallax and radial velocity before the separation is measured. '
      + 'Searches SIMBAD\'s objects, not Gaia\'s sources. Costs one request per 10 positions.',
    inputSchema: z.object({
      positions: z.array(z.object({
        ra,
        dec,
        epoch: z.number().optional().describe('The epoch of the position, as a Julian year; J2000 when left out.'),
      })).min(1).max(100).describe('The positions, 1 to 100.'),
      radius: z.string().min(1).max(64).describe('How far from each position: a number and arcsec, arcmin or deg, at most 60 arcsec.'),
      limit: z.number().int().min(1).max(50).optional().describe('The most objects per position, 1 to 50; 5 when left out.'),
      detail,
    }),
    annotations: READ_ONLY,
  }, async ({ positions, radius, limit, detail }) => reply(
    api('cross_match').post<{ data: MatchEntry[]; metadata: { counts: Record<string, number>; catalogs: CatalogInfo[] } }>(
      '/sky/match', { positions, radius, limit },
    ),
    detail === 'full',
    (body) => ({
      results: body.data.map(compactMatchEntry),
      counts: body.metadata.counts,
      catalogs: catalogs(body.metadata.catalogs),
    }),
  ))

  server.registerTool('get_catalog_record', {
    title: 'Get a catalog record',
    description:
      'One row of a catalog exactly as published: every column with its unit and description. Use it to check '
      + 'a value against its source: a value\'s catalog and record are in get_object\'s full answer '
      + '(`source.catalog`, `source.record`). Gaia DR3 and DR4 records exist for every source id.',
    inputSchema: z.object({
      catalog: z.string().min(1).max(100).describe('The catalog id, such as "simbad", "hipparcos", "gaia-dr4", "nasa-exoplanet-archive".'),
      record: z.string().min(1).max(1000).describe('The record key, as `source.record` gives it.'),
    }),
    annotations: READ_ONLY,
  }, async ({ catalog, record }) => reply(
    api('get_catalog_record').get<{ data: unknown; metadata: { catalogs: CatalogInfo[] } }>(
      `/catalogs/${segment(catalog)}/records/${segment(record)}`,
    ),
    false,
    (body) => ({ record: body.data, catalogs: catalogs(body.metadata.catalogs) }),
  ))
}

// --- Pieces of answers ---------------------------------------------------------------------

/** One end of a distance: the star that stands for the object, and its distance from the Sun. */
function end(e: DistanceBetweenResponse['data']['from']) {
  return { ...compactObject(e.object), via: e.via, distance_from_sun: compactDistance(e.distance_from_sun) }
}
