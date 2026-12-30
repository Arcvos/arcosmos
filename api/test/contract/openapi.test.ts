// The OpenAPI document: every route documented, every reference resolvable, and none of
// the mistakes that have bitten before (a shared component made nullable, a regex flag in
// a pattern, a description overwritten at a use site). Needs no database.
import { exports } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import { OTHER_VALUE } from '../../src/v1/open-enums.ts'
import { api } from '../helpers.ts'

const PATHS = [
  '/objects/{identifier}', '/objects/resolve', '/names', '/objects/{identifier}/planets', '/objects/{identifier}/members',
  '/objects/{identifier}/parents', '/objects/{identifier}/solutions', '/objects/{identifier}/system',
  '/objects/{identifier}/classifications', '/objects/{identifier}/exoplanet-candidates', '/objects/{identifier}/nearby', '/sky/nearby',
  '/objects/{identifier}/distance/{other}', '/objects/{identifier}/cone', '/sky/cone', '/sky/match', '/stars', '/stars/all', '/stars/bright',
  '/exoplanets', '/exoplanets/all', '/exoplanets/candidates', '/exoplanets/candidates/{id}',
  '/catalogs', '/catalogs/{id}', '/catalogs/{id}/records/{key}', '/catalogs/{id}/cone', '/types', '/types/{otype}',
  '/api-keys', '/api-keys/{id}', '/account',
]

let doc: any

beforeAll(async () => {
  const { status, body } = await api('/api/v1/openapi.json')
  expect(status).toBe(200)
  doc = body
})

const operations = () => Object.entries(doc.paths).flatMap(([path, ops]: [string, any]) =>
  Object.entries(ops).map(([method, op]: [string, any]) => ({ path, method, op })))

describe('OpenAPI document', () => {
  it('documents every route', () => {
    expect(Object.keys(doc.paths).sort()).toEqual([...PATHS].sort())
    expect(doc.servers).toEqual([{ url: '/api/v1' }])
  })

  it('gives every operation an id, a tag, a summary, a success, and the common errors', () => {
    const ids = new Set<string>()
    for (const { path, method, op } of operations()) {
      const where = `${method.toUpperCase()} ${path}`
      expect(op.operationId, where).toBeTruthy()
      expect(ids.has(op.operationId), `${where}: duplicate operationId`).toBe(false)
      ids.add(op.operationId)
      expect(op.tags?.length, where).toBeGreaterThan(0)
      expect(op.summary, where).toBeTruthy()
      const statuses = Object.keys(op.responses)
      expect(statuses.filter((s) => s === '200' || s === '201'), where).toHaveLength(1)
      // Every route refuses a query parameter it doesn't take (apiRoute), so each has a 400.
      expect(statuses, where).toEqual(expect.arrayContaining(['400', '401', '429', '500', '503']))
    }
  })

  // The Arrow streams' columns are only in their descriptions, where the contract check
  // (scripts/check-contract.mjs) can't see them. A column may be added after these, never
  // removed, renamed, moved or given another unit. The types are held by the integration tests.
  it('keeps the Arrow streams\' columns, in order and in their units', () => {
    const columns = (path: string) => [...doc.paths[path].get.description.matchAll(/^- `(\w+)`(?: \((.+?)\))?: /gm)]
      .map(([, name, unit]: string[]) => (unit ? `${name} ${unit}` : name))
    const withErrors = (name: string, unit?: string) => {
      const suffix = unit ? ` ${unit}` : ''
      return [`${name}${suffix}`, `${name}_error_plus${suffix}`, `${name}_error_minus${suffix}`, `${name}_limit`, `${name}_calculated`]
    }
    const stars = [
      'catalog', 'record', 'x pc', 'y pc', 'z pc', 'bp_rp mag', 'absolute_g_mag mag', 'parallax_over_error', 'planet_count',
      'gj', 'component', 'hip', 'name', 'g_rp_from_hip mag', 'absolute_g_mag_from_hip mag',
    ]
    const planets = [
      'id', 'name', 'host_id', 'host_name',
      ...withErrors('insolation_flux', 'S_earth'), ...withErrors('host_effective_temperature', 'K'),
      ...withErrors('host_log_luminosity', 'log10(L_sun)'), ...withErrors('semi_major_axis', 'AU'),
      ...withErrors('eccentricity'), ...withErrors('orbital_period', 'd'), ...withErrors('radius', 'R_earth'),
      ...withErrors('mass', 'M_earth'), ...withErrors('equilibrium_temperature', 'K'), ...withErrors('distance', 'pc'),
      'mass_basis', 'discovery_method', 'discovery_year',
      'host_distance pc', 'host_distance_uncertainty pc', 'host_distance_method', 'host_distance_catalog',
    ]
    expect(columns('/stars/all').slice(0, stars.length)).toEqual(stars)
    expect(columns('/exoplanets/all').slice(0, planets.length)).toEqual(planets)
  })

  it('documents a missing key and a bad key as the 401s of every route, and a missing session on the account routes', () => {
    for (const { path, method, op } of operations()) {
      const schema = op.responses['401'].content['application/json'].schema
      const refs = (schema.anyOf ?? schema.oneOf ?? []).map((s: any) => s.$ref)
      // The routes that manage an account and its keys may act for someone signed in on the website.
      const signedIn = path.startsWith('/api-keys') || path === '/account'
      const session = signedIn ? ['#/components/schemas/SignInRequiredError'] : []
      expect(refs.sort(), `${method.toUpperCase()} ${path}`).toEqual([
        '#/components/schemas/ApiKeyRequiredError', '#/components/schemas/InvalidApiKeyError', ...session,
      ])
    }
  })

  it('documents the rate limit as the 429 of every route, and the monthly quota as the 429 of every counted one, with Retry-After', () => {
    for (const { path, method, op } of operations()) {
      const where = `${method.toUpperCase()} ${path}`
      const response = op.responses['429']
      const schema = response.content['application/json'].schema
      const refs = (schema.anyOf ?? schema.oneOf ?? [schema]).map((s: any) => s.$ref).sort()
      // The account routes count toward no quota (quota.ts), so they can't be refused for it.
      const counted = !(path.startsWith('/api-keys') || path === '/account')
      expect(refs, where).toEqual(counted
        ? ['#/components/schemas/QuotaExceededError', '#/components/schemas/RateLimitedError']
        : ['#/components/schemas/RateLimitedError'])
      expect(response.headers['Retry-After'].schema.type, where).toBe('integer')
    }
  })

  it('requires an API key on every route', () => {
    expect(doc.components.securitySchemes.apiKey).toMatchObject({ type: 'http', scheme: 'bearer' })
    expect(doc.security).toEqual([{ apiKey: [] }])
    // No route overrides it, as `security: [{}]` would to make the key optional again.
    expect(operations().filter(({ op }) => op.security).map(({ path }) => path)).toEqual([])
  })

  it('resolves every $ref', () => {
    const refs = new Set<string>()
    ;(function walk(value: unknown) {
      if (Array.isArray(value)) value.forEach(walk)
      else if (value && typeof value === 'object') {
        const ref = (value as { $ref?: unknown }).$ref
        if (typeof ref === 'string') refs.add(ref)
        Object.values(value).forEach(walk)
      }
    })(doc)
    const missing = [...refs].filter((ref) => !doc.components.schemas[ref.replace('#/components/schemas/', '')])
    expect(missing).toEqual([])
  })

  it('has no shared component that allows null (orNull, not .nullable(), on registered schemas)', () => {
    const nullable = Object.entries(doc.components.schemas)
      .filter(([, schema]: [string, any]) => JSON.stringify(schema.type ?? '').includes('null')
        || (schema.oneOf ?? schema.anyOf ?? []).some((s: any) => s.type === 'null'))
      .map(([name]) => name)
    expect(nullable).toEqual([])
  })

  it('names the terms of service', () => {
    expect(doc.info.termsOfService).toBe('https://arcosmos.space/terms')
    expect(doc.info.description).toContain('(https://arcosmos.space/terms)')
  })

  it('keeps shared descriptions intact (no .openapi({...}) on a registered schema at a use site)', () => {
    const schemas = doc.components.schemas
    expect(schemas.Source.description).toBe('Where a value comes from.')
    expect(schemas.Distance.description).toMatch(/derived from parallax/i)
  })

  it('has parameter patterns that compile and carry no regex flags', () => {
    for (const { path, op } of operations()) {
      for (const param of op.parameters ?? []) {
        const pattern = param.schema?.pattern
        if (!pattern) continue
        expect(() => new RegExp(pattern), `${path} ${param.name}`).not.toThrow()
        expect(pattern, `${path} ${param.name}`).not.toMatch(/\/[a-z]+$/)
      }
    }
  })

  it('serves the Scalar reference page, out of search results', async () => {
    // The page is HTML, so it's fetched directly rather than through api(), which parses JSON.
    const page = await exports.default.fetch(new Request('https://api.test/api/v1/docs'))
    expect(page.status).toBe(200)
    expect(page.headers.get('X-Robots-Tag')).toBe('noindex')
    expect(await page.text()).toContain('/api/v1/openapi.json')
  })
})

// Open enums (open-enums.ts): a response enum that may gain values within v1 is written as
// its listed values or any other string. Every other enum in a response is closed on
// purpose, as the compatibility policy promises: fixed by its meaning, or an echo of the
// request, which only ever gives back what the client sent.
describe('open enums', () => {
  const isOpen = (schema: any) => schema.anyOf?.some((s: any) => s.description === OTHER_VALUE.description)

  /** Each schema a response can hold, by a readable path such as `ExoplanetQuery.mass_basis[]`. */
  function responseSchemas(): { path: string; schema: any }[] {
    const found: { path: string; schema: any }[] = []
    const walk = (node: any, path: string) => {
      if (Array.isArray(node)) return node.forEach((n) => walk(n, path))
      if (!node || typeof node !== 'object') return
      found.push({ path, schema: node })
      if (isOpen(node)) return
      for (const [key, value] of Object.entries(node)) {
        if (key === 'parameters' || key === 'requestBody') continue
        const structural = ['properties', 'anyOf', 'oneOf', 'allOf', 'content', 'schema'].includes(key)
          || /^\d+$/.test(key)
        walk(value, structural ? path : key === 'items' ? `${path}[]` : path ? `${path}.${key}` : key)
      }
    }
    walk(doc.components.schemas, '')
    for (const { path, method, op } of operations()) walk(op.responses, `${method.toUpperCase()} ${path}`)
    return found
  }

  it('writes each open enum as its listed values or any other string, and serves no marker', () => {
    expect(JSON.stringify(doc)).not.toContain('x-arcosmos-open-enum')
    const method = doc.components.schemas.DerivedValue.properties.method
    expect(method.anyOf).toEqual([
      { type: 'string', enum: expect.arrayContaining(['angular_diameter_and_parallax', 'luminosity_and_temperature']) },
      OTHER_VALUE,
    ])
    expect(method.description).toMatch(/how the value was computed/i)
    // A nullable one keeps null as a third choice.
    expect(doc.components.schemas.Account.properties.role.anyOf).toEqual([
      { type: 'string', enum: ['owner', 'member'] }, OTHER_VALUE, { type: 'null' },
    ])
    const open = responseSchemas().filter(({ schema }) => isOpen(schema)).map(({ path }) => path)
    expect(open).toEqual(expect.arrayContaining([
      'ResolutionByIdentifier.match', 'CanonicalType.type', 'NearbyStar.object.matched_by', 'NameCompletion.match',
    ]))
  })

  it('keeps a response enum closed only when its meaning fixes it, or it echoes the request', () => {
    const echo = (path: string) => /^\w+Query\./.test(path) || /\.query\./.test(path)
    const closed = responseSchemas()
      .filter(({ schema }) => Array.isArray(schema.enum) && schema.enum.filter((v: unknown) => v !== null).length > 1)
      .map(({ path }) => path)
    expect(closed.filter(echo).length).toBeGreaterThan(0)
    // Anything else here is a decision (open-enums.ts): make it an openEnum, or add it here.
    expect(closed.filter((path) => !echo(path))).toEqual(['Measurement.limit'])
  })

  it('leaves every request parameter and body closed', () => {
    const resolve = (node: any, seen = new Set<string>()): any => {
      if (Array.isArray(node)) return node.map((n) => resolve(n, seen))
      if (!node || typeof node !== 'object') return node
      if (typeof node.$ref === 'string' && !seen.has(node.$ref)) {
        seen.add(node.$ref)
        return resolve(doc.components.schemas[node.$ref.replace('#/components/schemas/', '')], seen)
      }
      return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, resolve(v, seen)]))
    }
    for (const { path, method, op } of operations()) {
      const request = JSON.stringify(resolve({ parameters: op.parameters, body: op.requestBody }))
      expect(request, `${method.toUpperCase()} ${path}`).not.toContain(OTHER_VALUE.description)
    }
  })
})
