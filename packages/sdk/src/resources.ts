// The API's routes as methods, grouped as its paths are: astro.objects.get('Vega') is
// GET /objects/Vega. Path parameters come first, then the query or body with the API's own
// names, then options for the request. Each returns the API's JSON as sent.
import type { Quantity } from '@arcosmos/astronomy'
import type { Operations, Schemas } from './api.ts'
import { Client, type ClientOptions, type Input, type OperationId, type RequestOptions, decimal } from './client.ts'
import { Paged } from './paging.ts'

type Query<O extends OperationId> = Operations[O]['query']
type Answer<O extends OperationId> = Promise<Operations[O]['response']>
type Pages<O extends OperationId> = Operations[O]['response'] extends { data: unknown[]; metadata: { page: { next_cursor: string | null } } }
  ? Paged<Operations[O]['response']>
  : never

/** The radius units POST /sky/match takes, in its body. */
const MATCH_RADIUS_UNITS = ['arcsec', 'arcmin', 'deg'] as const

/** What `sky.match` takes: the API's body, with the radius also as an angle. */
export type MatchInput = Omit<Schemas['MatchRequest'], 'radius'> & {
  /** How far from each position to look, at most 60 arcsec: `'2 arcsec'` or `q(2, 'arcsec')`. */
  radius: Schemas['MatchRequest']['radius'] | Quantity<'angle'>
}

function call<O extends OperationId>(
  client: Client, op: O, input: { path?: object; query?: object; body?: unknown }, options?: RequestOptions,
): Answer<O> {
  return client.request(op, input as Input<O>, options) as Answer<O>
}

function paged<O extends OperationId>(
  client: Client, op: O, path: object | undefined, query: object | undefined, options?: RequestOptions,
): Pages<O> {
  return new Paged((cursor) => call(client, op, { path, query: cursor === undefined ? query : { ...query, cursor } }, options) as never) as Pages<O>
}

function angleText(radius: string | Quantity<'angle'>): string {
  if (typeof radius === 'string') return radius
  if (radius.uncertainty || radius.limit) throw new TypeError('radius is a bound: give it without an uncertainty or limit')
  const unit = radius.unit.toString()
  const known = (MATCH_RADIUS_UNITS as readonly string[]).includes(unit)
  return `${decimal(known ? radius.value : radius.valueIn('arcsec'))} ${known ? unit : 'arcsec'}`
}

/**
 * The Arcosmos API: `new Arcosmos({ apiKey })`, or `new Arcosmos()` to read ARCOSMOS_API_KEY.
 *
 * ```ts
 * const astro = new Arcosmos()
 * const { data } = await astro.objects.get('Proxima Centauri')
 * for await (const star of astro.objects.nearby('Proxima Centauri', { radius: '10 ly' })) { ... }
 * ```
 *
 * Every method returns the API's JSON as it sends it, typed from its OpenAPI document. Lists
 * in pages return a `Paged`: await it for the first page, iterate it for every result.
 */
export class Arcosmos extends Client {
  /** Objects by name, designation or id, and what relates to them: `/objects`. */
  readonly objects = {
    /** An object with its identifiers, relations and every catalog's measurements. `GET /objects/{identifier}` */
    get: (identifier: string, options?: RequestOptions): Answer<'getObject'> =>
      call(this, 'getObject', { path: { identifier } }, options),
    /** The planets an object hosts. `GET /objects/{identifier}/planets` */
    planets: (identifier: string, options?: RequestOptions): Answer<'listPlanets'> =>
      call(this, 'listPlanets', { path: { identifier } }, options),
    /** Stars within a distance in space of an object, nearest first. `GET /objects/{identifier}/nearby` */
    nearby: (identifier: string, query: Query<'listNearbyStars'>, options?: RequestOptions): Pages<'listNearbyStars'> =>
      paged(this, 'listNearbyStars', { identifier }, query, options),
    /** The distance in space between two stars. `GET /objects/{identifier}/distance/{other}` */
    distance: (identifier: string, other: string, options?: RequestOptions): Answer<'getDistance'> =>
      call(this, 'getDistance', { path: { identifier, other } }, options),
    /** Up to 100 identifiers at once, each with its own status. `POST /objects/resolve` */
    resolve: (body: Schemas['ResolveRequest'], options?: RequestOptions): Answer<'resolveIdentifiers'> =>
      call(this, 'resolveIdentifiers', { body }, options),
    /** The objects filed under an object in SIMBAD's hierarchy. `GET /objects/{identifier}/members` */
    members: (identifier: string, query: Query<'listMembers'> = {}, options?: RequestOptions): Pages<'listMembers'> =>
      paged(this, 'listMembers', { identifier }, query, options),
    /** The objects an object is filed under in SIMBAD's hierarchy. `GET /objects/{identifier}/parents` */
    parents: (identifier: string, query: Query<'listParents'> = {}, options?: RequestOptions): Pages<'listParents'> =>
      paged(this, 'listParents', { identifier }, query, options),
    /** Every published parameter set for a planet or its host. `GET /objects/{identifier}/solutions` */
    solutions: (identifier: string, options?: RequestOptions): Answer<'listSolutions'> =>
      call(this, 'listSolutions', { path: { identifier } }, options),
    /** A star's whole system: its stars and their planets. `GET /objects/{identifier}/system` */
    system: (identifier: string, options?: RequestOptions): Answer<'getSystem'> =>
      call(this, 'getSystem', { path: { identifier } }, options),
    /** Objects within an angle of an object on the sky, nearest first. `GET /objects/{identifier}/cone` */
    cone: (identifier: string, query: Query<'listObjectsAround'>, options?: RequestOptions): Pages<'listObjectsAround'> =>
      paged(this, 'listObjectsAround', { identifier }, query, options),
    /** Every type SIMBAD assigns an object, with where each came from. `GET /objects/{identifier}/classifications` */
    classifications: (identifier: string, options?: RequestOptions): Answer<'listClassifications'> =>
      call(this, 'listClassifications', { path: { identifier } }, options),
    /** Gaia DR4's exoplanet candidates around an object. `GET /objects/{identifier}/exoplanet-candidates` */
    exoplanetCandidates: (identifier: string, options?: RequestOptions): Answer<'listObjectExoplanetCandidates'> =>
      call(this, 'listObjectExoplanetCandidates', { path: { identifier } }, options),
  }

  /** Searches by position: `/sky`. */
  readonly sky = {
    /** Stars within a distance in space of a point, nearest first. `GET /sky/nearby` */
    nearby: (query: Query<'listStarsNearPoint'>, options?: RequestOptions): Pages<'listStarsNearPoint'> =>
      paged(this, 'listStarsNearPoint', undefined, query, options),
    /** Objects within an angle of a point on the sky, nearest first. `GET /sky/cone` */
    cone: (query: Query<'searchCone'>, options?: RequestOptions): Pages<'searchCone'> =>
      paged(this, 'searchCone', undefined, query, options),
    /** The objects near each of up to 100 positions, at their epochs. `POST /sky/match` */
    match: (body: MatchInput, options?: RequestOptions): Answer<'matchPositions'> =>
      call(this, 'matchPositions', { body: { ...body, radius: angleText(body.radius) } }, options),
  }

  /** The nearby-stars table and the brightest stars: `/stars`. */
  readonly stars = {
    /** Stars within about 100 pc, filtered and sorted. `GET /stars` */
    search: (query: Query<'searchStars'> = {}, options?: RequestOptions): Pages<'searchStars'> =>
      paged(this, 'searchStars', undefined, query, options),
    /** The Hipparcos stars, brightest first. `GET /stars/bright` */
    bright: (query: Query<'listBrightStars'> = {}, options?: RequestOptions): Pages<'listBrightStars'> =>
      paged(this, 'listBrightStars', undefined, query, options),
    /**
     * Every row of the nearby-stars table as an Apache Arrow IPC stream, about 25 MB. Read the
     * Response with apache-arrow's `tableFromIPC(response)`. `GET /stars/all`
     */
    all: (options?: RequestOptions): Promise<Response> => this.request('allStars', {}, options),
  }

  /** The NASA Exoplanet Archive's planets and Gaia DR4's exoplanet candidates: `/exoplanets`. */
  readonly exoplanets = {
    /** Planets filtered by distance, size, mass, orbit and discovery. `GET /exoplanets` */
    search: (query: Query<'searchExoplanets'> = {}, options?: RequestOptions): Pages<'searchExoplanets'> =>
      paged(this, 'searchExoplanets', undefined, query, options),
    /** Gaia DR4's exoplanet candidates, filtered by method, flags, confirmation and distance. `GET /exoplanets/candidates` */
    candidates: (query: Query<'searchExoplanetCandidates'> = {}, options?: RequestOptions): Pages<'searchExoplanetCandidates'> =>
      paged(this, 'searchExoplanetCandidates', undefined, query, options),
    /** One Gaia DR4 exoplanet candidate, with its host and every solution. `GET /exoplanets/candidates/{id}` */
    candidate: (id: string, options?: RequestOptions): Answer<'getExoplanetCandidate'> =>
      call(this, 'getExoplanetCandidate', { path: { id } }, options),
    /**
     * Every planet of the archive's composite table as an Apache Arrow IPC stream, about 6,500
     * rows. Read the Response with apache-arrow's `tableFromIPC(response)`. `GET /exoplanets/all`
     */
    all: (options?: RequestOptions): Promise<Response> => this.request('allExoplanets', {}, options),
  }

  /** The catalogs behind every value, their releases and rows: `/catalogs`. */
  readonly catalogs = {
    /** Every catalog, with its release, license and citation. `GET /catalogs` */
    list: (options?: RequestOptions): Answer<'listCatalogs'> => call(this, 'listCatalogs', {}, options),
    /** One catalog, with its columns' documentation. `GET /catalogs/{id}` */
    get: (id: string, options?: RequestOptions): Answer<'getCatalog'> => call(this, 'getCatalog', { path: { id } }, options),
    /** One row of a catalog, as published. `GET /catalogs/{id}/records/{key}` */
    record: (id: string, key: string, options?: RequestOptions): Answer<'getCatalogRecord'> =>
      call(this, 'getCatalogRecord', { path: { id, key } }, options),
    /** A catalog's rows within an angle of a point, in sky order. `GET /catalogs/{id}/cone` */
    cone: (id: string, query: Query<'catalogCone'>, options?: RequestOptions): Pages<'catalogCone'> =>
      paged(this, 'catalogCone', { id }, query, options),
  }

  /** Canonical types and SIMBAD's: `/types`. */
  readonly types = {
    /** Every canonical type and SIMBAD type, with the mapping between them. `GET /types` */
    list: (options?: RequestOptions): Answer<'listTypes'> => call(this, 'listTypes', {}, options),
    /** One SIMBAD type, with its ancestors, subtypes and candidates. `GET /types/{otype}` */
    get: (otype: string, options?: RequestOptions): Answer<'getType'> => call(this, 'getType', { path: { otype } }, options),
  }

  /** Name completion: `/names`. */
  readonly names = {
    /** Objects whose names start with what was typed, for a search box. `GET /names` */
    complete: (query: Query<'completeNames'>, options?: RequestOptions): Answer<'completeNames'> =>
      call(this, 'completeNames', { query }, options),
  }

  /** The account a key belongs to: `/account`. Not counted toward the quota. */
  readonly account = {
    /** The plan, this month's quota, the keys and 30 days of usage. `GET /account` */
    get: (options?: RequestOptions): Answer<'getAccount'> => call(this, 'getAccount', {}, options),
  }

  /** A key's own usage, and revoking it: `/api-keys`. Keys are created on the website. */
  readonly apiKeys = {
    /** A key with its usage by route. `GET /api-keys/{id}` */
    get: (id: string, options?: RequestOptions): Answer<'getApiKey'> => call(this, 'getApiKey', { path: { id } }, options),
    /** Revokes a key at once. `DELETE /api-keys/{id}` */
    revoke: (id: string, options?: RequestOptions): Answer<'revokeApiKey'> => call(this, 'revokeApiKey', { path: { id } }, options),
  }

  constructor(options: ClientOptions = {}) {
    super(options)
  }
}
