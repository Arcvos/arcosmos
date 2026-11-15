// The public API, version 1. Every response is { data, metadata } on success and
// { error: { code, message, details? } } on failure.
//
// Routes are declared with createRoute (Zod OpenAPI), which gives three things from one
// definition: request validation, the OpenAPI document at /api/v1/openapi.json (rendered
// by Scalar at /api/v1/docs), and the route types RPC clients use. Add routes to the
// chain that builds `routes` below (directly, or as a router mounted with .route), or
// clients won't see them.
import { Scalar } from '@scalar/hono-api-reference'
import { HTTPException } from 'hono/http-exception'
import { connectionString, databaseUnavailable, openDatabase, type Sql } from '../db.ts'
import { catalogs } from './catalogs.ts'
import { classifications } from './classifications.ts'
import { objectConeRoute, searchObjectCone, searchSkyCone, skyConeRoute } from './cone.ts'
import { ApiError } from './envelope.ts'
import { exoplanets } from './exoplanets.ts'
import { listMembersRoute, listParentsRoute, loadHierarchy } from './hierarchy.ts'
import { distanceBetween, distanceRoute, listNearbyRoute, nearPointRoute, searchNearby, searchNearPoint } from './nearby.ts'
import { catalogInfo, getObjectRoute, loadObject, objectSummary, resolveObject } from './objects.ts'
import { listPlanetsRoute, loadPlanets } from './planets.ts'
import { resolveBatch, resolveBatchRoute } from './resolve.ts'
import { createRouter, resolutionCatalogs } from './router.ts'
import { listSolutionsRoute, loadSolutions } from './solutions.ts'
import { stars } from './stars.ts'
import { getSystemRoute, loadSystem } from './system.ts'

/** The metadata every response starts with. */
const stamp = () => ({ api_version: 'v1' as const, generated_at: new Date().toISOString() })

/** Where the root app mounts this API. */
export const V1_BASE = '/api/v1'

// Pinned so the docs page doesn't change under us. Scalar's renderer loads from this CDN.
const SCALAR_CDN = 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.76.4'

const v1 = createRouter()

// One database client per request, opened only if the route needs it (the docs don't),
// and closed after the response.
v1.use('*', async (c, next) => {
  let sql: Sql | undefined
  c.set('db', () => {
    if (sql) return sql
    const url = connectionString(c.env)
    if (!url) throw new ApiError(503, 'unavailable', 'The database is not configured.')
    return (sql = openDatabase(url))
  })
  try {
    await next()
  } finally {
    if (sql) c.executionCtx.waitUntil(sql.end())
  }
})

v1.onError((err, c) => {
  if (err instanceof ApiError) return c.json(err.body(), err.status)
  // Hono's validators throw these for a body they can't read: 400 for malformed JSON,
  // 415 for a body that isn't JSON at all.
  if (err instanceof HTTPException && err.status === 415) {
    return c.json({ error: { code: 'unsupported_media_type', message: 'Send the body as JSON, with Content-Type: application/json.' } }, 415)
  }
  if (err instanceof HTTPException && err.status >= 400 && err.status < 500) {
    const message = err.message || 'The request body could not be read.'
    return c.json({ error: { code: 'invalid_request', message, details: { target: 'body', issues: [{ path: '', message }] } } }, 400)
  }
  if (databaseUnavailable(err)) {
    console.error(err)
    return c.json({ error: { code: 'unavailable', message: 'The database cannot be reached. Try again shortly.' } }, 503)
  }
  console.error(err)
  return c.json({ error: { code: 'internal_error', message: 'The request failed on our side.' } }, 500)
})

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
    const result = await resolveBatch(sql, c.req.valid('json').identifiers)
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
  .route('/', exoplanets)
  .route('/', classifications)
  .route('/', stars)

// The OpenAPI document and its reference page. Not chained, so they stay out of AppType.
v1.doc31('/openapi.json', {
  openapi: '3.1.0',
  info: {
    title: 'Arcosmos API',
    version: 'v1',
    description: [
      'One API for public astronomical data. Resolve any name or designation to one object and get '
        + 'what the hosted catalogs hold for it: SIMBAD, the NASA Exoplanet Archive, CNS5 and GCNS so far.',
      '**Responses.** A success is `{ data, metadata }`. An error is `{ error: { code, message, details? } }`, '
        + 'with the HTTP status saying which kind. A query parameter a route doesn\'t take is a 400, so a typo '
        + 'is never silently ignored.',
      '**Provenance.** Every value names its source: the catalog, the release, and the record it was read '
        + 'from, plus the publication when the catalog gives one. Catalog values are as published, never '
        + 'converted, averaged or combined, and their uncertainties are kept. Values the API derives, such as '
        + 'the distance between two stars, are documented as derived and carry propagated uncertainties. '
        + '`metadata.catalogs` lists each catalog a response draws on, with its license and citation. SIMBAD '
        + 'data is under the ODbL 1.0 and needs attribution.',
      '**Status.** In development and running locally. Endpoints and shapes may still change.',
    ].join('\n\n'),
  },
  servers: [{ url: V1_BASE }],
  tags: [
    { name: 'Objects', description: 'Stars, planets, galaxies and anything else with a name.' },
    { name: 'Spatial', description: 'Searches by position and distance.' },
    { name: 'Exoplanets', description: 'Searching the planets the hosted catalogs list.' },
    { name: 'Catalogs', description: 'The catalogs Arcosmos hosts, their releases, licenses and columns.' },
    { name: 'Stars', description: 'Searching the nearby-star volume by distance, brightness and color.' },
    { name: 'Types', description: 'Object types: SIMBAD\'s classification vocabulary and Arcosmos\'s canonical types.' },
  ],
})

v1.get('/docs', Scalar({
  url: `${V1_BASE}/openapi.json`,
  pageTitle: 'Arcosmos API',
  theme: 'deepSpace',
  cdn: SCALAR_CDN,
}))
