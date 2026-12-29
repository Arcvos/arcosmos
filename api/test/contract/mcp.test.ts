// The MCP endpoint (src/mcp/server.ts), without a database: who may call it, what it
// lists, that each tool's parameters are its routes', and that a tool's call reaches its
// route with the caller's key (and a first-party key's visitor and app) and is recorded as
// the tool's. Without a database, test/setup.ts lets the fixture keys through, so routes
// answer until they read data.
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import listing from '../../server.json'
import { INSTRUCTIONS, MCP_PATH, SERVER_INFO } from '../../src/mcp/server.ts'
import { DEFAULT_ROWS } from '../../src/mcp/tools.ts'
import { CLIENT_KEY, TEST_ACCOUNT_ID, TEST_KEY } from '../fixture-keys.ts'
import { api, apiWithBindings, fakeDataset, fakeLimiter } from '../helpers.ts'
import { callTool, mcp, mcpInit, toolAnswer } from '../mcp.ts'

/** Each tool, the operations it calls, its parameters named otherwise there, and those only the tool has. */
const TOOLS: Record<string, { operations: string[]; renamed?: Record<string, string>; own?: string[] }> = {
  resolve_names: { operations: ['resolveIdentifiers'], renamed: { names: 'identifiers' } },
  get_object: { operations: ['getObject'], own: ['quantities'] },
  get_system: { operations: ['getSystem'] },
  search_exoplanets: { operations: ['searchExoplanets'] },
  search_stars: { operations: ['searchStars'] },
  stars_near: { operations: ['listNearbyStars', 'listStarsNearPoint'] },
  distance_between: { operations: ['getDistance'], renamed: { from: 'identifier', to: 'other' } },
  cone_search: { operations: ['listObjectsAround', 'searchCone'] },
  cross_match: { operations: ['matchPositions'] },
  get_catalog_record: { operations: ['getCatalogRecord'], renamed: { catalog: 'id', record: 'key' } },
}

/**
 * Each tool's parameters, those it requires first. Tools follow v1's policy, which the
 * contract check (scripts/check-contract.mjs) can't hold them to, since they aren't in the
 * OpenAPI document: add a parameter here, never remove or rename one, nor require another.
 */
const PARAMETERS: Record<string, { required: string[]; optional: string[] }> = {
  resolve_names: { required: ['names'], optional: ['detail'] },
  get_object: { required: ['identifier'], optional: ['quantities', 'detail'] },
  get_system: { required: ['identifier'], optional: ['detail'] },
  search_exoplanets: {
    required: [],
    optional: [
      'distance_min', 'distance_max', 'host_distance_min', 'host_distance_max', 'radius_min', 'radius_max',
      'mass_min', 'mass_max', 'mass_basis',
      'orbital_period_min', 'orbital_period_max', 'equilibrium_temperature_min', 'equilibrium_temperature_max',
      'insolation_flux_min', 'insolation_flux_max', 'discovery_method', 'discovery_year_min', 'discovery_year_max',
      'calculated', 'sort', 'order', 'limit', 'cursor', 'detail',
    ],
  },
  search_stars: {
    required: [],
    optional: [
      'distance_min', 'distance_max', 'g_mag_min', 'g_mag_max', 'absolute_g_mag_min', 'absolute_g_mag_max', 'bp_rp_min',
      'bp_rp_max', 'parallax_over_error_min', 'has_planets', 'sort', 'order', 'limit', 'cursor', 'detail',
    ],
  },
  stars_near: { required: ['radius'], optional: ['identifier', 'ra', 'dec', 'distance', 'has_planets', 'limit', 'cursor', 'detail'] },
  distance_between: { required: ['from', 'to'], optional: ['detail'] },
  cone_search: { required: ['radius'], optional: ['identifier', 'ra', 'dec', 'limit', 'cursor', 'detail'] },
  cross_match: { required: ['positions', 'radius'], optional: ['limit', 'detail'] },
  get_catalog_record: { required: ['catalog', 'record'], optional: [] },
}

/** A parameter every tool has that no route does. */
const SHARED_OWN = ['detail']

describe('who may call /mcp', () => {
  it('needs an API key or a sign-in, and says where to sign in', async () => {
    const { response, body } = await mcp('tools/list', {}, { authorization: '' })
    expect(response.status).toBe(401)
    // MCP_URL is set (vitest.config.ts), so the challenge names the protected resource metadata.
    expect(response.headers.get('www-authenticate')).toBe(
      'Bearer resource_metadata="https://api.test/.well-known/oauth-protected-resource/mcp", scope="data:read"')
    expect(body.error.code).toBe('api_key_required')
  })

  it('publishes its protected resource metadata', async () => {
    const response = await exports.default.fetch(new Request('https://api.test/.well-known/oauth-protected-resource/mcp'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      resource: 'https://api.test/mcp',
      authorization_servers: ['https://arcosmos.test/auth'],
      scopes_supported: ['data:read'],
      bearer_methods_supported: ['header'],
      resource_name: 'Arcosmos',
      resource_documentation: 'https://arcosmos.test/docs/guides/mcp',
    })
  })

  it('refuses a malformed key as the API does', async () => {
    for (const authorization of ['Bearer nope', 'Basic dXNlcjpwYXNz']) {
      const { response, body } = await mcp('tools/list', {}, { authorization })
      expect(response.status, authorization).toBe(401)
      expect(body.error.code).toBe('invalid_api_key')
    }
  })

  it('refuses a browser origin', async () => {
    const { response } = await mcp('tools/list', {}, { origin: 'https://example.com' })
    expect(response.status).toBe(403)
  })

  it('serves a client of the 2025 revisions too, without keeping a session', async () => {
    const response = await exports.default.fetch(new Request('https://api.test/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${TEST_KEY.secret}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'arcosmos-tests', version: '0' } },
      }),
    }))
    expect(response.status).toBe(200)
    const text = await response.text()
    // The 2025 transport answers as an event stream: one event, the result.
    const data = JSON.parse(text.split('\n').find((line) => line.startsWith('data: '))!.slice(6))
    expect(data.result.serverInfo.name).toBe('arcosmos')
    expect(data.result.instructions).toBe(INSTRUCTIONS)
    expect(response.headers.get('mcp-session-id')).toBeNull()
  })
})

describe('the tools', () => {
  it('are the ten, each read-only, described, and typed by a JSON Schema', async () => {
    const { response, body } = await mcp('tools/list')
    expect(response.status).toBe(200)
    const tools = body.result.tools as { name: string; description: string; inputSchema: any; annotations: any }[]
    expect(tools.map((t) => t.name).sort()).toEqual(Object.keys(TOOLS).sort())
    for (const tool of tools) {
      expect(tool.description.length, tool.name).toBeGreaterThan(80)
      expect(tool.annotations, tool.name).toMatchObject({ readOnlyHint: true, destructiveHint: false })
      expect(tool.inputSchema.type, tool.name).toBe('object')
      // Every parameter says what it is, for the model choosing a value.
      for (const [name, schema] of Object.entries<any>(tool.inputSchema.properties)) {
        expect(schema.description, `${tool.name}.${name}`).toBeTruthy()
      }
    }
  })

  it('keep their parameters, and which of them they require', async () => {
    const { body } = await mcp('tools/list')
    const given = Object.fromEntries(body.result.tools.map((tool: any) => {
      const required: string[] = tool.inputSchema.required ?? []
      const optional = Object.keys(tool.inputSchema.properties).filter((name) => !required.includes(name))
      return [tool.name, { required: [...required].sort(), optional: optional.sort() }]
    }))
    const kept = Object.fromEntries(Object.entries(PARAMETERS).map(([name, { required, optional }]) => (
      [name, { required: [...required].sort(), optional: [...optional].sort() }])))
    expect(given).toEqual(kept)
  })

  it('take their parameters under the names their routes use', async () => {
    const { body: doc } = await api('/api/v1/openapi.json')
    const operations = new Map<string, Set<string>>()
    for (const methods of Object.values<any>(doc.paths)) {
      for (const op of Object.values<any>(methods)) {
        const names = new Set<string>((op.parameters ?? []).map((p: any) => p.name))
        let bodySchema = op.requestBody?.content?.['application/json']?.schema
        if (bodySchema?.$ref) bodySchema = doc.components.schemas[bodySchema.$ref.split('/').at(-1)]
        for (const name of Object.keys(bodySchema?.properties ?? {})) names.add(name)
        operations.set(op.operationId, names)
      }
    }
    const { body } = await mcp('tools/list')
    for (const tool of body.result.tools) {
      const spec = TOOLS[tool.name]
      const accepted = new Set(spec.operations.flatMap((id) => {
        expect(operations.has(id), id).toBe(true)
        return [...operations.get(id)!]
      }))
      for (const name of Object.keys(tool.inputSchema.properties)) {
        if (SHARED_OWN.includes(name) || spec.own?.includes(name)) continue
        expect(accepted, `${tool.name}.${name}`).toContain(spec.renamed?.[name] ?? name)
      }
    }
  })

  it('reject arguments their schema refuses, as a tool error', async () => {
    const { isError, value } = await callTool('get_object', {})
    expect(isError).toBe(true)
    expect(JSON.stringify(value)).toContain('identifier')
  })

  it('need either an object or a point to search around, not both', async () => {
    for (const args of [{ radius: '1 pc' }, { identifier: 'Vega', ra: 1, dec: 2, distance: '1 pc', radius: '1 pc' }, { ra: 1, radius: '1 pc' }]) {
      const { isError, value } = await callTool('stars_near', args)
      expect(isError, JSON.stringify(args)).toBe(true)
      expect(value.error.message).toBe('Give either identifier, or ra, dec and distance.')
    }
    const { isError } = await callTool('cone_search', { radius: '1 arcsec' })
    expect(isError).toBe(true)
  })
})

describe('a tool call', () => {
  it('reaches its route, whose refusal is the tool\'s error with its code', async () => {
    // A bound without a unit: refused by the route before any data is read.
    const { isError, value } = await callTool('search_stars', { distance_max: '5' })
    expect(isError).toBe(true)
    expect(value.error).toMatchObject({ status: 400, code: 'invalid_request' })
    expect(value.error.message).toBeTruthy()
  })

  it('is recorded as its route\'s request, from the caller\'s key, naming the tool', async () => {
    const dataset = fakeDataset()
    const init = mcpInit('tools/call', { name: 'search_stars', arguments: { distance_max: '5' } })
    const { response, body } = await apiWithBindings('/mcp', init, { REQUESTS: dataset })
    expect(response.status).toBe(200)
    expect(toolAnswer(body.result).isError).toBe(true)
    expect(dataset.points).toHaveLength(1)
    const [point] = dataset.points
    expect(point.indexes).toEqual([TEST_KEY.id])
    expect(point.blobs?.slice(0, 2)).toEqual(['GET', '/stars'])
    expect(point.blobs?.[2]).toContain(`limit=${DEFAULT_ROWS}`)
    expect(point.blobs?.[6]).toBe('mcp:search_stars')
    expect(point.doubles?.[0]).toBe(400)
  })

  it('from a first-party key, carries its visitor and app, so it is limited and labelled as its direct calls are', async () => {
    const [dataset, visitor] = [fakeDataset(), fakeLimiter(true)]
    const headers = { authorization: `Bearer ${CLIENT_KEY.secret}`, 'x-arcosmos-visitor': '198.18.0.9', 'x-arcosmos-app': 'load-test' }
    const init = mcpInit('tools/call', { name: 'search_stars', arguments: { distance_max: '5' } }, headers)
    await apiWithBindings('/mcp', init, { REQUESTS: dataset, RL_VISITOR: visitor })
    expect(visitor.keys).toEqual([`${CLIENT_KEY.id}:198.18.0.9`])
    expect(dataset.points.map((p) => [p.indexes, p.blobs?.[4], p.blobs?.[6]])).toEqual([[[CLIENT_KEY.id], 'load-test', 'mcp:search_stars']])
  })

  it('from an ordinary key, carries the same headers, which the route ignores as it would sent directly', async () => {
    const [dataset, visitor, account] = [fakeDataset(), fakeLimiter(true), fakeLimiter(true)]
    const headers = { 'x-arcosmos-visitor': '198.18.0.9', 'x-arcosmos-app': 'load-test' }
    const init = mcpInit('tools/call', { name: 'search_stars', arguments: { distance_max: '5' } }, headers)
    await apiWithBindings('/mcp', init, { REQUESTS: dataset, RL_VISITOR: visitor, RL_FREE: account })
    expect(visitor.keys).toEqual([])
    expect(account.keys).toEqual([TEST_ACCOUNT_ID])
    expect(dataset.points.map((p) => p.blobs?.[4])).toEqual([''])
  })

  it('reaches no route for a listing, so records nothing', async () => {
    const dataset = fakeDataset()
    await apiWithBindings('/mcp', mcpInit('tools/list'), { REQUESTS: dataset })
    expect(dataset.points).toEqual([])
  })

  it('names no tool when the same route is called directly', async () => {
    const dataset = fakeDataset()
    await apiWithBindings('/api/v1/stars?distance_max=5', { headers: { authorization: `Bearer ${CLIENT_KEY.secret}` } }, { REQUESTS: dataset })
    expect(dataset.points.map((p) => p.blobs?.[6])).toEqual([''])
  })
})

describe('the listing in the MCP Registry (server.json)', () => {
  it('names the server as it names itself, at its version', () => {
    expect(listing.title).toBe(SERVER_INFO.title)
    expect(listing.version).toBe(SERVER_INFO.version)
    // The registry checks the namespace against arcosmos.space's DNS, and caps the description.
    expect(listing.name).toMatch(/^space\.arcosmos\/[a-z0-9._-]+$/)
    expect(listing.description.length).toBeLessThanOrEqual(100)
  })

  it('points at the production endpoint, with a key as a bearer token or a sign-in', () => {
    expect(listing.remotes).toEqual([expect.objectContaining({ type: 'streamable-http', url: `https://api.arcosmos.space${MCP_PATH}` })])
    const [header] = listing.remotes[0].headers
    // Optional: a client that sends no key is asked to sign in (OAuth, src/oauth.ts).
    expect(header).toMatchObject({ name: 'Authorization', value: 'Bearer {api_key}', isRequired: false, isSecret: true })
    expect(header.variables.api_key).toMatchObject({ isRequired: true, isSecret: true })
  })
})
