// The public API, version 1. Every response is { data, metadata } on success and
// { error: { code, message, details? } } on failure.
//
// Routes are declared with createRoute (Zod OpenAPI), which gives three things from one
// definition: request validation, the OpenAPI document at /api/v1/openapi.json (rendered
// by Scalar at /api/v1/docs), and the route types RPC clients use. Add routes to the
// chain that builds `routes` below (directly, or as a router mounted with .route), or
// clients won't see them.
import { Scalar } from '@scalar/hono-api-reference'
import type { Context } from 'hono'
import { account } from './account.ts'
import { apiKeys } from './api-keys.ts'
import { responseCache } from './cache.ts'
import { brightStars } from './bright-stars.ts'
import { names } from './names.ts'
import { catalogCone } from './catalog-cone.ts'
import { catalogs } from './catalogs.ts'
import { classifications } from './classifications.ts'
import { objectConeRoute, searchObjectCone, searchSkyCone, skyConeRoute } from './cone.ts'
import { requestDatabases } from './databases.ts'
import { answerError } from './errors.ts'
import { candidates } from './candidates.ts'
import { exoplanets } from './exoplanets.ts'
import { allExoplanetsRouter } from './exoplanets-all.ts'
import { gaiaLookup, withGaia } from './gaia-sources.ts'
import { listMembersRoute, listParentsRoute, loadHierarchy } from './hierarchy.ts'
import { API_KEYS_PAGE, PRICING_PAGE, TERMS_PAGE, authenticate } from './keys.ts'
import { distanceBetween, distanceRoute, listNearbyRoute, nearPointRoute, searchNearby, searchNearPoint } from './nearby.ts'
import { catalogInfo, getObjectRoute, loadObject, objectSummary, resolveObject } from './objects.ts'
import { openEnums } from './open-enums.ts'
import { match } from './match.ts'
import { listPlanetsRoute, loadPlanets } from './planets.ts'
import { periodOf } from './period.ts'
import {
  IDENTIFIERS_PER_REQUEST, QUOTA_LIMIT_HEADER, QUOTA_REMAINING_HEADER, QUOTA_RESET_HEADER,
  batchCost, countsToward, quota, requestCost,
} from './quota.ts'
import { RATE_TIERS, RATE_WINDOW_SECONDS, gaiaAdmission, rateLimit, uncachedAdmission } from './rate-limit.ts'
import { resolveBatch, resolveBatchRoute } from './resolve.ts'
import { createRouter, resolutionCatalogs } from './router.ts'
import { listSolutionsRoute, loadSolutions } from './solutions.ts'
import { stars } from './stars.ts'
import { allStarsRouter } from './stars-all.ts'
import { getSystemRoute, loadSystem } from './system.ts'
import { meteredRoute, recordRequest, requestRecord } from './usage.ts'
import { docsPolicy, newNonce } from '../security-headers.ts'

/** The metadata every response starts with. */
const stamp = () => ({ api_version: 'v1' as const, generated_at: new Date().toISOString() })

/** Where the root app mounts this API. */
export const V1_BASE = '/api/v1'

// Scalar's renderer, from a CDN. Pinned, and refused by the browser unless it hashes to
// SCALAR_INTEGRITY: readers type their API keys into this page. A new version needs both:
// openssl dgst -sha384 -binary dist/browser/standalone.js | base64
const SCALAR_CDN = 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.76.4/dist/browser/standalone.js'
const SCALAR_INTEGRITY = 'sha384-hwB9WroDTpZaI38gr+u9CXA6ksz5gUYgD2GxXazKl/agT1L2GWUiRFWGJYNiFu4Q'

const v1 = createRouter()

// The documented routes, as 'GET /objects/{identifier}': the requests worth recording.
let documented: Set<string> | undefined
function documentedRoutes(): Set<string> {
  return documented ??= new Set(v1.openAPIRegistry.definitions.flatMap((d) =>
    d.type === 'route' ? [`${d.route.method.toUpperCase()} ${d.route.path}`] : []))
}

/** The routes any client may read without a key: the reference page and the document it renders. */
const PUBLIC_PATHS = new Set([`${V1_BASE}/docs`, `${V1_BASE}/openapi.json`])

// Two database clients per request, each opened only if the request needs it (the docs
// need neither, databases.ts): `db` for catalog reads, which Hyperdrive may cache, and `dbFresh` for
// keys and usage, which it must not (db.ts). Both are closed after the response. The
// request is recorded after the response too (usage.ts): its detail in Analytics Engine,
// and a customer's request in the database as well, counted by day and route and toward
// its account's monthly quota (quota.ts) in one statement.
v1.use('*', async (c, next) => {
  const started = Date.now()
  const databases = requestDatabases(c.env)
  c.set('db', databases.db)
  c.set('dbFresh', databases.dbFresh)
  c.set('apiKey', null)
  try {
    await next()
  } finally {
    const record = requestRecord(c, V1_BASE, documentedRoutes(), started)
    const account = c.var.apiKey?.account
    const usage = record && account && countsToward(record.status)
      ? { account_id: account.id, period: periodOf(new Date(started)), requests: requestCost(c) }
      : null
    // A first-party request is only a data point: it leaves the database alone (usage.ts).
    const saved = record ? recordRequest(c, record, usage, databases.hasFresh ? databases.dbFresh : null) : null
    if (saved || databases.opened()) {
      c.executionCtx.waitUntil((async () => {
        await saved
        await databases.close()
      })())
    }
  }
})

// A Gaia source with no stored object is read from the tiles on R2, wherever a route
// resolves or loads an object (gaia-sources.ts). A first-party client's visitor may start
// only so many such reads a minute (gaiaAdmission, rate-limit.ts); by the first read, the
// key has been authenticated below.
v1.use('*', (c, next) => withGaia(gaiaLookup(c.env.CATALOGS, gaiaAdmission(c)), next))

// Every other route needs a good key (keys.ts), and then passes its account's rate limit
// (rate-limit.ts) and monthly quota (quota.ts). The middleware above has set apiKey to
// null; authenticate sets it.
v1.use('*', (c, next) => PUBLIC_PATHS.has(c.req.path) ? next() : authenticate(c, next))
v1.use('*', rateLimit)
v1.use('*', quota((c) => meteredRoute(c, V1_BASE, documentedRoutes()) !== null))
// Repeated GET reads of data routes are answered from the Cache API (cache.ts), once the
// request has been checked and counted above.
v1.use('*', responseCache((c) => meteredRoute(c, V1_BASE, documentedRoutes()) !== null))
// What the cache didn't answer reaches the database: a first-party client's visitors may
// send only so many such requests a minute (rate-limit.ts).
v1.use('*', uncachedAdmission((c) => meteredRoute(c, V1_BASE, documentedRoutes()) !== null))

v1.onError(answerError)

/** The documented routes. Their types are what RPC clients (AppType) see. */
export const routes = v1
  .openapi(getObjectRoute, async (c) => {
    const sql = c.var.db()
    const { id, resolution } = await resolveObject(sql, c.req.valid('param').identifier)
    const { data, catalogs } = await loadObject(sql, id)
    return c.json({
      data,
      metadata: {
        api_version: 'v1' as const,
        generated_at: new Date().toISOString(),
        resolution,
        // Every catalog the response draws on, with the release read and what its
        // license asks: SIMBAD's ODbL requires attribution.
        catalogs,
      },
    }, 200)
  })
  .openapi(listPlanetsRoute, async (c) => {
    const sql = c.var.db()
    const { id, resolution } = await resolveObject(sql, c.req.valid('param').identifier)
    const [target, planets] = await Promise.all([objectSummary(sql, id), loadPlanets(sql, id)])
    return c.json({
      data: planets.data,
      metadata: {
        api_version: 'v1' as const,
        generated_at: new Date().toISOString(),
        resolution,
        target,
        catalogs: await catalogInfo(sql, [...resolutionCatalogs(resolution), ...planets.catalogs]),
      },
    }, 200)
  })
  .openapi(listNearbyRoute, async (c) => {
    const sql = c.var.db()
    const { id, resolution } = await resolveObject(sql, c.req.valid('param').identifier)
    const nearby = await searchNearby(sql, id, c.req.valid('query'))
    return c.json({
      data: nearby.data,
      metadata: {
        api_version: 'v1' as const,
        generated_at: new Date().toISOString(),
        resolution,
        ...nearby.metadata,
        catalogs: await catalogInfo(sql, [...resolutionCatalogs(resolution), ...nearby.catalogs]),
      },
    }, 200)
  })
  .openapi(nearPointRoute, async (c) => {
    const sql = c.var.db()
    const nearby = await searchNearPoint(sql, c.req.valid('query'))
    return c.json({
      data: nearby.data,
      metadata: { ...stamp(), ...nearby.metadata, catalogs: await catalogInfo(sql, nearby.catalogs) },
    }, 200)
  })
  .openapi(distanceRoute, async (c) => {
    const sql = c.var.db()
    const { identifier, other } = c.req.valid('param')
    const [from, to] = await Promise.all([resolveObject(sql, identifier), resolveObject(sql, other)])
    const result = await distanceBetween(sql, from.id, to.id)
    return c.json({
      data: result.data,
      metadata: {
        ...stamp(),
        resolution: { from: from.resolution, to: to.resolution },
        catalogs: await catalogInfo(sql, [
          ...resolutionCatalogs(from.resolution), ...resolutionCatalogs(to.resolution), ...result.catalogs,
        ]),
      },
    }, 200)
  })
  .openapi(resolveBatchRoute, async (c) => {
    const sql = c.var.db()
    const { identifiers } = c.req.valid('json')
    c.set('requestCost', batchCost(identifiers.length))
    const result = await resolveBatch(sql, identifiers)
    return c.json({
      data: result.data,
      metadata: { ...stamp(), counts: result.counts, catalogs: await catalogInfo(sql, result.catalogs) },
    }, 200)
  })
  .openapi(listMembersRoute, async (c) => {
    const sql = c.var.db()
    const { id, resolution } = await resolveObject(sql, c.req.valid('param').identifier)
    const [target, links] = await Promise.all([objectSummary(sql, id), loadHierarchy(sql, id, 'members', c.req.valid('query'))])
    return c.json({
      data: links.data,
      metadata: {
        ...stamp(), resolution, target, page: links.page,
        catalogs: await catalogInfo(sql, [...resolutionCatalogs(resolution), ...links.catalogs]),
      },
    }, 200)
  })
  .openapi(listParentsRoute, async (c) => {
    const sql = c.var.db()
    const { id, resolution } = await resolveObject(sql, c.req.valid('param').identifier)
    const [target, links] = await Promise.all([objectSummary(sql, id), loadHierarchy(sql, id, 'parents', c.req.valid('query'))])
    return c.json({
      data: links.data,
      metadata: {
        ...stamp(), resolution, target, page: links.page,
        catalogs: await catalogInfo(sql, [...resolutionCatalogs(resolution), ...links.catalogs]),
      },
    }, 200)
  })
  .openapi(listSolutionsRoute, async (c) => {
    const sql = c.var.db()
    const { id, resolution } = await resolveObject(sql, c.req.valid('param').identifier)
    const [target, solutions] = await Promise.all([objectSummary(sql, id), loadSolutions(sql, id)])
    return c.json({
      data: solutions.data,
      metadata: {
        ...stamp(), resolution, target,
        catalogs: await catalogInfo(sql, [...resolutionCatalogs(resolution), ...solutions.catalogs]),
      },
    }, 200)
  })
  .openapi(getSystemRoute, async (c) => {
    const sql = c.var.db()
    const { id, resolution } = await resolveObject(sql, c.req.valid('param').identifier)
    const system = await loadSystem(sql, id)
    return c.json({
      data: system.data,
      metadata: {
        ...stamp(), resolution, target: system.target, found_by: system.foundBy, stars_truncated: system.truncated,
        catalogs: await catalogInfo(sql, [...resolutionCatalogs(resolution), ...system.catalogs]),
      },
    }, 200)
  })
  .openapi(skyConeRoute, async (c) => {
    const sql = c.var.db()
    const cone = await searchSkyCone(sql, c.req.valid('query'))
    return c.json({
      data: cone.data,
      metadata: { ...stamp(), ...cone.metadata, catalogs: await catalogInfo(sql, cone.catalogs) },
    }, 200)
  })
  .openapi(objectConeRoute, async (c) => {
    const sql = c.var.db()
    const { id, resolution } = await resolveObject(sql, c.req.valid('param').identifier)
    const cone = await searchObjectCone(sql, id, c.req.valid('query'))
    return c.json({
      data: cone.data,
      metadata: {
        ...stamp(), resolution, target: cone.target, ...cone.metadata,
        catalogs: await catalogInfo(sql, [...resolutionCatalogs(resolution), ...cone.catalogs]),
      },
    }, 200)
  })
  .route('/', catalogs)
  .route('/', catalogCone)
  .route('/', exoplanets)
  .route('/', allExoplanetsRouter)
  .route('/', candidates)
  .route('/', classifications)
  .route('/', stars)
  .route('/', allStarsRouter)
  .route('/', brightStars)
  .route('/', names)
  .route('/', match)
  .route('/', apiKeys)
  .route('/', account)

// The OpenAPI document and its reference page. Not chained, so they stay out of AppType.
v1.openAPIRegistry.registerComponent('securitySchemes', 'apiKey', {
  type: 'http',
  scheme: 'bearer',
  description: `An Arcosmos API key (\`arc_…\`), created at [arcosmos.space](${API_KEYS_PAGE}). Every route needs one.`,
})

// The compatibility policy. It binds every change to /api/v1: AGENTS.md (API conventions)
// says what it means for the code.
const VERSIONING = [
  '**Versioning.** This is version 1 of the API, and it is stable: within v1, nothing changes in a way '
    + 'that breaks a client written against this reference. A breaking change waits for version 2, at '
    + '`/api/v2`, and v1 keeps answering for at least 12 months after v2 is released.',
  '**What may change within v1.** Additions, which a client should ignore until it uses them:\n\n'
    + '- new routes, and new optional query parameters;\n'
    + '- new fields in responses, anywhere, including `metadata` and an error\'s `details`;\n'
    + '- new values of an open enum, written here as one of the listed values or any other string. Handle a '
    + 'value you don\'t know. Every other enum keeps its values, or, where it echoes your request, gives back '
    + 'only what you sent;\n'
    + '- new error codes, on any route: read `error.code` when you know it, else go by the HTTP status;\n'
    + '- new quantities among an object\'s measurements, and new units, as catalogs are added: read each value with '
    + 'its `unit`;\n'
    + '- new columns in the Arrow streams (`GET /stars/all`, `GET /exoplanets/all`), after the ones there now, and '
    + 'new values in their dictionary columns. Read a column by its name;\n'
    + '- how cursors are written. Page with the cursor you were just given; don\'t store or build one.',
  '**What doesn\'t change within v1.** No route, parameter or field is removed or renamed. A field keeps its '
    + 'type, its unit and its meaning, and an optional parameter never becomes required.',
  '**What changes with the data.** Values follow the catalogs. A new release or a SIMBAD update can rename '
    + 'an object, add or revise its measurements, or merge two objects into one, and none of that is a breaking '
    + 'change. An object\'s `id` keeps working, though: an object merged into another resolves to it, with '
    + '`resolution.merged_from` naming the id asked for. So store objects by `id`, not by name. Every value '
    + 'names the catalog release it came from.',
]

const DOCUMENT: Parameters<typeof v1.getOpenAPI31Document>[0] = {
  openapi: '3.1.0',
  info: {
    title: 'Arcosmos API',
    version: 'v1',
    termsOfService: TERMS_PAGE,
    description: [
      'One API for public astronomical data. Resolve any name or designation to one object and get '
        + 'what the hosted catalogs hold for it: SIMBAD, Gaia DR3 and DR4, the NASA Exoplanet Archive and others. '
        + '`GET /catalogs` lists them.',
      '**Responses.** A success is `{ data, metadata }`. An error is `{ error: { code, message, details? } }`, '
        + 'with the HTTP status saying which kind. A query parameter a route doesn\'t take is a 400, so a typo '
        + 'is never silently ignored.',
      '**Provenance.** Every value names its source: the catalog, the release, and the record it was read '
        + 'from, plus the publication when the catalog gives one. Catalog values are as published, never '
        + 'converted, averaged or combined, and their uncertainties are kept. Values the API derives, such as '
        + 'the distance between two stars, are documented as derived and carry propagated uncertainties. '
        + '`metadata.catalogs` lists each catalog a response draws on, with its license and citation. SIMBAD '
        + 'data is under the ODbL 1.0 and needs attribution.',
      `**Terms and licenses.** Using the API means agreeing to the [terms of service](${TERMS_PAGE}). Each catalog's `
        + 'data keeps its own license. Gaia\'s is CC BY-NC 3.0 IGO, so commercial use needs ESA\'s authorization, which '
        + 'an API key doesn\'t include.',
      '**Data freshness.** SIMBAD and the NASA Exoplanet Archive are refreshed once a month. The other '
        + 'catalogs are fixed releases, replaced when their publishers issue new ones. `GET /catalogs/{id}` '
        + 'gives each release and when the API started serving it. A name SIMBAD added since the latest '
        + 'refresh isn\'t found until the next one.',
      '**API keys.** Every route needs a key, sent as `Authorization: Bearer <key>`, and each request is '
        + `recorded against it. Create a key at [arcosmos.space/api-keys](${API_KEYS_PAGE}). A request without a key `
        + 'is a 401 `api_key_required`; one with a malformed, unknown or revoked key is a 401 `invalid_api_key`.',
      `**Monthly quotas.** An account's plan sets how many requests its keys may make each calendar month, in UTC `
        + `(see [pricing](${PRICING_PAGE})). Each call is one request, except \`POST /objects/resolve\`, which counts `
        + `one per ${IDENTIFIERS_PER_REQUEST} identifiers, and \`POST /sky/match\`, one per ${IDENTIFIERS_PER_REQUEST} `
        + `positions, both rounded up. Answers with a 429 or 5xx status don't count, and neither do `
        + 'the `/account` and `/api-keys` routes. Every counted response carries '
        + `\`${QUOTA_LIMIT_HEADER}\`, \`${QUOTA_REMAINING_HEADER}\` and \`${QUOTA_RESET_HEADER}\` (when the next month `
        + 'starts). Once the quota is used up, requests are a 429 `quota_exceeded`, with a `Retry-After` until the month '
        + 'ends. `GET /account` shows where the account stands.',
      `**Rate limits.** An account's keys share a burst limit, set by its plan: about ${RATE_TIERS.free.limit} requests `
        + `every ${RATE_WINDOW_SECONDS} seconds on Free, ${RATE_TIERS.starter.limit} on Starter and `
        + `${RATE_TIERS.pro.limit} on Pro. Past that, requests are a 429 \`rate_limited\` with a \`Retry-After\` header, `
        + 'until the window has passed. An address that keeps sending keys that don\'t work gets the same answer '
        + 'for them, and working keys sent from it are still answered.',
      ...VERSIONING,
    ].join('\n\n'),
  },
  servers: [{ url: V1_BASE }],
  // Every route needs a key. Only this document and the reference page don't, and neither is in it.
  security: [{ apiKey: [] }],
  tags: [
    { name: 'Objects', description: 'Stars, planets, galaxies and anything else with a name.' },
    { name: 'Spatial', description: 'Searches by position and distance.' },
    { name: 'Exoplanets', description: 'Searching the planets the hosted catalogs list.' },
    { name: 'Catalogs', description: 'The catalogs Arcosmos hosts, their releases, licenses and columns.' },
    { name: 'Stars', description: 'Searching the nearby-star volume by distance, brightness and color.' },
    { name: 'Types', description: 'Object types: SIMBAD\'s classification vocabulary and Arcosmos\'s canonical types.' },
    {
      name: 'API keys',
      description: 'Seeing what a key has been used for, and revoking it. Keys belong to accounts, and are '
        + `created and listed at [arcosmos.space](${API_KEYS_PAGE}), signed in; a key can read and revoke itself.`,
    },
    { name: 'Account', description: 'An account and what its keys have been used for.' },
  ],
}

// Generated per request, as doc31 does, then with each open enum written as its listed
// values or any other string (open-enums.ts).
v1.get('/openapi.json', (c) => c.json(openEnums(v1.getOpenAPI31Document(DOCUMENT))))

// Kept out of search results: the website's reference (https://arcosmos.space/docs/api) is
// the one to find, written out on the server where this page draws itself in the browser.
v1.get('/docs', async (c, next) => {
  const nonce = newNonce()
  const page = await Scalar({
    url: `${V1_BASE}/openapi.json`,
    pageTitle: 'Arcosmos API',
    theme: 'deepSpace',
    cdn: SCALAR_CDN,
    nonce,
  })(c as unknown as Context, next)
  const html = await (page as Response).text()
  return c.html(html.replace(`src="${SCALAR_CDN}"`, `$& integrity="${SCALAR_INTEGRITY}" crossorigin="anonymous"`), 200, {
    'X-Robots-Tag': 'noindex',
    'Content-Security-Policy': docsPolicy(nonce),
  })
})
