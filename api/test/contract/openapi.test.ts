// The OpenAPI document: every route documented, every reference resolvable, and none of
// the mistakes that have bitten before (a shared component made nullable, a regex flag in
// a pattern, a description overwritten at a use site). Needs no database.
import { exports } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import { api } from '../helpers.ts'

const PATHS = [
  '/objects/{identifier}', '/objects/resolve', '/names', '/objects/{identifier}/planets', '/objects/{identifier}/members',
  '/objects/{identifier}/parents', '/objects/{identifier}/solutions', '/objects/{identifier}/system',
  '/objects/{identifier}/classifications', '/objects/{identifier}/nearby', '/sky/nearby',
  '/objects/{identifier}/distance/{other}', '/objects/{identifier}/cone', '/sky/cone', '/stars', '/stars/all', '/stars/bright',
  '/exoplanets',
  '/catalogs', '/catalogs/{id}', '/catalogs/{id}/records/{key}', '/types', '/types/{otype}',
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
      expect(statuses, where).toEqual(expect.arrayContaining(['401', '429', '500', '503']))
    }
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

  it('serves the Scalar reference page', async () => {
    // The page is HTML, so it's fetched directly rather than through api(), which parses JSON.
    const page = await exports.default.fetch(new Request('https://api.test/api/v1/docs'))
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('/api/v1/openapi.json')
  })
})
