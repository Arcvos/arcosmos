// POST /api/v1/api-keys, GET and DELETE /api-keys/:id, and GET /api-keys/:id/requests
//
// There are no accounts yet. Keys are created through Arcosmos's own website: only a
// first-party key (api_keys.client) may call POST /api-keys. A key manages only itself:
// the routes that read or revoke a key must be called with that key. Once accounts exist,
// keys will be created by signed-in users, and an account will manage its keys.
//
// Every query here uses the uncached client (dbFresh), so usage and revocation show at once.
// Usage is read from api_requests, which index.ts fills after each response (usage.ts).
import { z } from '@hono/zod-openapi'
import type { Context, MiddlewareHandler } from 'hono'
import {
  ApiKeyResponseSchema, ApiRequestsResponseSchema, NewApiKeyResponseSchema, RevokedApiKeyResponseSchema,
  type ApiKey, type ApiKeyUsage, type ApiRequest,
} from './api-keys-schemas.ts'
import { ApiError } from './envelope.ts'
import { API_KEYS_PAGE, generateKey, keyDigest, keyPrefix } from './keys.ts'
import { apiRoute, createRouter, cursorParam, type V1Env } from './router.ts'
import {
  ForbiddenSchema, InvalidRequestSchema, UnsupportedMediaTypeSchema, commonErrors, json,
} from './schemas.ts'

const TAG = 'API keys'
const MAX_LIMIT = 100
const LIMIT_MESSAGE = `limit must be a whole number from 1 to ${MAX_LIMIT}.`

const keyIdParams = z.object({
  id: z.uuid({ error: 'An API key id is a UUID, as POST /api-keys returns it.' }).openapi({
    description: 'The key\'s id, as `POST /api-keys` returns it.',
    example: '0b5e6c1e-4f7a-4d2b-9a43-6f1e2d8c9b10',
  }),
})

/** The errors of a route that a key calls on itself. */
const ownKeyErrors = {
  ...commonErrors,
  403: json(ForbiddenSchema, 'The request was made with a different key. A key reads and revokes only itself.'),
}

/**
 * Lets only a first-party key through: until accounts exist, keys are created on the
 * Arcosmos website, which calls the API with its own key. Checked before the body is.
 */
const firstPartyOnly: MiddlewareHandler<V1Env> = async (c, next) => {
  if (!c.var.apiKey?.client) {
    throw new ApiError(403, 'forbidden',
      `Create API keys at ${API_KEYS_PAGE}. Until accounts arrive, only Arcosmos's own apps may create keys.`)
  }
  await next()
}

const createApiKeyRoute = apiRoute({
  method: 'post',
  path: '/api-keys',
  operationId: 'createApiKey',
  tags: [TAG],
  summary: 'Create an API key',
  description:
    'Creates a key and returns it in `secret`. Send it with every request as `Authorization: Bearer <key>`, '
    + 'and each request is recorded against it. `GET /api-keys/{id}` then shows what the key has been used for.\n\n'
    + '**The key is shown once.** Arcosmos stores only a hash of it. Keep it somewhere safe, and create '
    + 'another if it is lost.\n\n'
    + `**Create keys at [arcosmos.space](${API_KEYS_PAGE}).** Until accounts arrive, only Arcosmos's own apps may call `
    + 'this route; any other key gets a 403. A key manages only itself.',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({
            name: z.string()
              .trim()
              .min(1, 'A key name must not be blank. Leave it out for none.')
              .max(100, 'A key name must be at most 100 characters.')
              .regex(/^[^\u0000-\u001f\u007f]*$/, 'A key name must not contain control characters.')
              .optional()
              .openapi({ description: 'A label to tell your keys apart.', example: 'Thesis pipeline' }),
          }).openapi('NewApiKeyRequest'),
        },
      },
    },
  },
  responses: {
    201: json(NewApiKeyResponseSchema, 'The new key. `secret` is the key itself, shown only this once.'),
    400: json(InvalidRequestSchema, 'The name is blank, too long or has control characters, or the body has other fields.'),
    403: json(ForbiddenSchema, `The key is not one of Arcosmos's own apps. Create keys at [arcosmos.space](${API_KEYS_PAGE}).`),
    415: json(UnsupportedMediaTypeSchema, 'A body was sent, but not as JSON.'),
    ...commonErrors,
  },
}, firstPartyOnly)

const getApiKeyRoute = apiRoute({
  method: 'get',
  path: '/api-keys/{id}',
  operationId: 'getApiKey',
  tags: [TAG],
  summary: 'Look up an API key and its usage',
  description:
    'The key, and how much it has been used: how many requests it has made, when, and to which routes. '
    + 'Call it with the key itself. Requests to the `/api-keys` routes aren\'t counted, so checking '
    + 'a key doesn\'t add to its usage.',
  request: { params: keyIdParams },
  responses: {
    200: json(ApiKeyResponseSchema, 'The key and its usage.'),
    400: json(InvalidRequestSchema, 'The id is not a UUID.'),
    ...ownKeyErrors,
  },
})

const listApiKeyRequestsRoute = apiRoute({
  method: 'get',
  path: '/api-keys/{id}/requests',
  operationId: 'listApiKeyRequests',
  tags: [TAG],
  summary: 'List the requests made with an API key',
  description:
    'Every request made with the key to a data route, newest first: the route, the path as requested, '
    + 'the status and how long the API took. Call it with the key itself.',
  request: {
    params: keyIdParams,
    query: z.object({
      limit: z.coerce.number<string>({ error: LIMIT_MESSAGE }).int(LIMIT_MESSAGE).min(1, LIMIT_MESSAGE)
        .max(MAX_LIMIT, LIMIT_MESSAGE).default(50).openapi({ description: 'Requests per page.' }),
      cursor: cursorParam(),
    }),
  },
  responses: {
    200: json(ApiRequestsResponseSchema, 'The requests, newest first, possibly none.'),
    400: json(InvalidRequestSchema, 'A parameter is invalid.'),
    ...ownKeyErrors,
  },
})

const revokeApiKeyRoute = apiRoute({
  method: 'delete',
  path: '/api-keys/{id}',
  operationId: 'revokeApiKey',
  tags: [TAG],
  summary: 'Revoke an API key',
  description:
    'Revokes the key at once and for good: every later request that sends it gets a 401. Call it with the '
    + 'key itself. Its recorded requests are kept.',
  request: { params: keyIdParams },
  responses: {
    200: json(RevokedApiKeyResponseSchema, 'The key, now revoked.'),
    400: json(InvalidRequestSchema, 'The id is not a UUID.'),
    ...ownKeyErrors,
  },
})

// --- Reading --------------------------------------------------------------------------

interface KeyRow {
  id: string
  name: string | null
  prefix: string
  created_at: Date
  revoked_at: Date | null
}

const KEY_COLUMNS = ['id', 'name', 'prefix', 'created_at', 'revoked_at']

function apiKey(row: KeyRow): ApiKey {
  return { ...row, created_at: row.created_at.toISOString(), revoked_at: row.revoked_at?.toISOString() ?? null }
}

function metadata() {
  return { api_version: 'v1' as const, generated_at: new Date().toISOString() }
}

/**
 * The id in the path, once the request is known to be made with that key. Until accounts
 * exist, a key is managed only with itself. Any other key gets the same 403 whether or
 * not the id exists, so ids can't be probed.
 */
function ownKey(c: Context<V1Env>, id: string): string {
  // authenticate (keys.ts) has already refused a request without a good key.
  const key = c.var.apiKey!
  if (key.id !== id) {
    throw new ApiError(403, 'forbidden', 'A key reads and revokes only itself. Send the key whose id is in the path.')
  }
  return id
}

async function keyUsage(c: Context<V1Env>, id: string): Promise<ApiKeyUsage> {
  const rows = await c.var.dbFresh()<{ method: string; route: string; requests: number; first: Date; last: Date }[]>`
    select method, route, count(*)::float8 as requests, min(requested_at) as first, max(requested_at) as last
    from api_requests
    where api_key_id = ${id}
    group by method, route
    order by requests desc, route, method`
  const firsts = rows.map((r) => r.first.getTime())
  const lasts = rows.map((r) => r.last.getTime())
  return {
    requests: rows.reduce((sum, r) => sum + r.requests, 0),
    first_request_at: rows.length ? new Date(Math.min(...firsts)).toISOString() : null,
    last_request_at: rows.length ? new Date(Math.max(...lasts)).toISOString() : null,
    routes: rows.map((r) => ({ method: r.method, route: r.route, requests: r.requests, last_request_at: r.last.toISOString() })),
  }
}

// The request log is keyset-paginated, newest first: on the time a request arrived, then
// the row id. Rows are written after each response, so ids alone can be out of order.

type Before = [requestedAt: string, id: string]

interface Cursor {
  key: string
  before: Before
}

function invalidCursor(message: string) {
  return new ApiError(400, 'invalid_request', message, { target: 'query', issues: [{ path: 'cursor', message }] })
}

function encodeCursor(cursor: Cursor): string {
  return btoa(JSON.stringify(cursor)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decodeCursor(text: string, key: string): Before {
  let cursor: Cursor
  try {
    cursor = JSON.parse(atob(text.replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    throw invalidCursor('The cursor is not one this API issued.')
  }
  // Checked to the column types, so an edited cursor is a 400 rather than a SQL error.
  const [requestedAt, id] = Array.isArray(cursor?.before) ? cursor.before : []
  if (typeof requestedAt !== 'string' || !z.iso.datetime().safeParse(requestedAt).success
      || typeof id !== 'string' || !/^\d{1,19}$/.test(id) || BigInt(id) > 9_223_372_036_854_775_807n) {
    throw invalidCursor('The cursor is not one this API issued.')
  }
  if (cursor.key !== key) throw invalidCursor('The cursor belongs to a different key\'s requests.')
  return [requestedAt, id]
}

// --- Routes ---------------------------------------------------------------------------

export const apiKeys = createRouter()
  .openapi(createApiKeyRoute, async (c) => {
    const { name } = c.req.valid('json')
    const secret = generateKey()
    const sql = c.var.dbFresh()
    const [row] = await sql<KeyRow[]>`
      insert into api_keys (name, prefix, secret_sha256)
      values (${name ?? null}, ${keyPrefix(secret)}, ${await keyDigest(secret)})
      returning ${sql(KEY_COLUMNS)}`
    // The body holds the key, so nothing along the way may keep a copy.
    c.header('Cache-Control', 'no-store')
    return c.json({ data: { ...apiKey(row), secret }, metadata: metadata() }, 201)
  })
  .openapi(getApiKeyRoute, async (c) => {
    const id = ownKey(c, c.req.valid('param').id)
    const sql = c.var.dbFresh()
    const [[row], usage] = await Promise.all([
      sql<KeyRow[]>`select ${sql(KEY_COLUMNS)} from api_keys where id = ${id}`,
      keyUsage(c, id),
    ])
    return c.json({ data: { ...apiKey(row), usage }, metadata: metadata() }, 200)
  })
  .openapi(listApiKeyRequestsRoute, async (c) => {
    const id = ownKey(c, c.req.valid('param').id)
    const { limit, cursor } = c.req.valid('query')
    const before = cursor ? decodeCursor(cursor, id) : null
    const sql = c.var.dbFresh()
    const [rows, [{ total }]] = await Promise.all([
      sql<(Omit<ApiRequest, 'requested_at'> & { id: string; requested_at: Date })[]>`
        select id::text, requested_at, method, route, path, status, duration_ms
        from api_requests
        where api_key_id = ${id}
          ${before === null ? sql`` : sql`and (requested_at, id) < (${before[0]}::timestamptz, ${before[1]}::bigint)`}
        order by requested_at desc, id desc
        limit ${limit + 1}`,
      sql<{ total: number }[]>`select count(*)::float8 as total from api_requests where api_key_id = ${id}`,
    ])
    const page = rows.slice(0, limit)
    const last = page.at(-1)
    return c.json({
      data: page.map(({ id: _, requested_at, ...r }) => ({ ...r, requested_at: requested_at.toISOString() })),
      metadata: {
        ...metadata(),
        page: {
          limit,
          total,
          next_cursor: rows.length > limit && last
            ? encodeCursor({ key: id, before: [last.requested_at.toISOString(), last.id] })
            : null,
        },
      },
    }, 200)
  })
  .openapi(revokeApiKeyRoute, async (c) => {
    const id = ownKey(c, c.req.valid('param').id)
    const sql = c.var.dbFresh()
    const [row] = await sql<KeyRow[]>`
      update api_keys set revoked_at = coalesce(revoked_at, now())
      where id = ${id}
      returning ${sql(KEY_COLUMNS)}`
    return c.json({ data: apiKey(row), metadata: metadata() }, 200)
  })
