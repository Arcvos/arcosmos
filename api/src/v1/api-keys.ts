// GET and POST /api/v1/api-keys, and GET and DELETE /api-keys/:id
//
// A key belongs to an account (db/migrations/0011), and people manage their account's keys
// signed in on Arcosmos's website. The site calls these routes with its own first-party key
// and the person's session (session.ts), so creating and listing keys is open to nobody
// else: any other key gets a 403. A key may still read and revoke itself, so a script can
// check its own usage and a leaked key can be shut off with nothing but the key.
//
// Every query here uses the uncached client (dbFresh), so usage and revocation show at once.
// Usage is read from api_usage_daily, the counts index.ts adds to after each response
// (usage.ts). A first-party key's requests aren't counted there, so its usage here is none.
import { z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import type { TransactionSql } from 'postgres'
import {
  ApiKeyResponseSchema, ApiKeysResponseSchema, KeyLimitReachedSchema,
  NewApiKeyResponseSchema, RevokedApiKeyResponseSchema,
  type ApiKey, type ApiKeyUsage,
} from './api-keys-schemas.ts'
import { ApiError } from './envelope.ts'
import { API_KEYS_PAGE, issueKey, keyDigest, keyPrefix } from './keys.ts'
import { apiRoute, createRouter, cursorParam, type V1Env } from './router.ts'
import { ForbiddenSchema, InvalidRequestSchema, UnsupportedMediaTypeSchema, json } from './schemas.ts'
import { requireViewer, signInRequired, signedInErrors, signedInOnly } from './session.ts'

const TAG = 'API keys'
const MAX_LIMIT = 100
const LIMIT_MESSAGE = `limit must be a whole number from 1 to ${MAX_LIMIT}.`

const keyIdParams = z.object({
  id: z.uuid({ error: 'An API key id is a UUID, as POST /api-keys returns it.' }).openapi({
    description: 'The key\'s id, as `POST /api-keys` returns it.',
    example: '0b5e6c1e-4f7a-4d2b-9a43-6f1e2d8c9b10',
  }),
})

const limitParam = (fallback: number) =>
  z.coerce.number<string>({ error: LIMIT_MESSAGE }).int(LIMIT_MESSAGE).min(1, LIMIT_MESSAGE)
    .max(MAX_LIMIT, LIMIT_MESSAGE).default(fallback)

/** The errors of a route that a key calls on itself, or that a member calls on their account's key. */
const ownKeyErrors = {
  ...signedInErrors,
  403: json(ForbiddenSchema,
    'The key in the path isn\'t the one the request was made with. A key reads and revokes only itself.'),
}

const notSignedInSite = `Only Arcosmos's website, for someone signed in, may call this route; any other key gets a 403. `
  + `Create and list keys at [arcosmos.space](${API_KEYS_PAGE}).`

const createApiKeyRoute = apiRoute({
  method: 'post',
  path: '/api-keys',
  operationId: 'createApiKey',
  tags: [TAG],
  summary: 'Create an API key',
  description:
    'Creates a key for the signed-in person\'s account and returns it in `secret`. Send it with every request '
    + 'as `Authorization: Bearer <key>`, and each request is recorded against it. `GET /api-keys/{id}` then '
    + 'shows what the key has been used for.\n\n'
    + '**The key is shown once.** Arcosmos stores only a hash of it. Keep it somewhere safe, and create '
    + 'another if it is lost.\n\n'
    + 'An account may hold as many unrevoked keys at once as its plan allows (2 on Free); past that, revoke '
    + 'one first. Connections, the keys apps make when someone connects them by signing in, don\'t count.\n\n'
    + notSignedInSite,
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
    403: json(ForbiddenSchema, `The key is not Arcosmos's website. Create keys at [arcosmos.space](${API_KEYS_PAGE}).`),
    409: json(KeyLimitReachedSchema, 'The account already holds as many unrevoked keys as its plan allows.'),
    415: json(UnsupportedMediaTypeSchema, 'A body was sent, but not as JSON.'),
    ...signedInErrors,
  },
}, signedInOnly)

const listApiKeysRoute = apiRoute({
  method: 'get',
  path: '/api-keys',
  operationId: 'listApiKeys',
  tags: [TAG],
  summary: 'List an account\'s API keys',
  description:
    'The signed-in person\'s account\'s keys, revoked ones included, newest first. Only each key\'s prefix '
    + 'is shown: the full key is shown once, when it is created. Connections, the keys apps made when someone '
    + 'connected them by signing in (as MCP clients do at `/mcp`), are listed too, with `connection` set.\n\n'
    + notSignedInSite,
  request: {
    query: z.object({
      limit: limitParam(50).openapi({ description: 'Keys per page.' }),
      cursor: cursorParam(),
    }),
  },
  responses: {
    200: json(ApiKeysResponseSchema, 'The account\'s keys, newest first, possibly none.'),
    400: json(InvalidRequestSchema, 'A parameter is invalid.'),
    403: json(ForbiddenSchema, `The key is not Arcosmos's website. List keys at [arcosmos.space](${API_KEYS_PAGE}).`),
    ...signedInErrors,
  },
}, signedInOnly)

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

const revokeApiKeyRoute = apiRoute({
  method: 'delete',
  path: '/api-keys/{id}',
  operationId: 'revokeApiKey',
  tags: [TAG],
  summary: 'Revoke an API key',
  description:
    'Revokes the key at once and for good: every later request that sends it gets a 401. Call it with the '
    + 'key itself. Its usage stays on record.\n\n'
    + 'Revoking a connection disconnects its app: its access tokens are refused from then on, it can\'t get '
    + 'new ones, and connecting it again asks the person again.',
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
  /** Set for a connection: the app that made it by signing in (oauth.ts). */
  oauth_client_id: string | null
}

const KEY_COLUMNS = ['id', 'name', 'prefix', 'created_at', 'revoked_at', 'oauth_client_id']

function apiKey({ oauth_client_id, ...row }: KeyRow): ApiKey {
  return {
    ...row,
    created_at: row.created_at.toISOString(),
    revoked_at: row.revoked_at?.toISOString() ?? null,
    connection: oauth_client_id === null ? null : { client_id: oauth_client_id },
  }
}

/**
 * Forgets what a revoked connection's app was given: its refresh tokens, and codes it hasn't
 * exchanged, so it can't get another access token, and the person's consent, so connecting
 * it again asks again. A code exchange or a refresh already past those reads the consent
 * before it gets a connection (../oauth.ts), so the revocation holds for them too. Access
 * tokens already issued are refused at /mcp once the connection is revoked.
 *
 * Tokens and consent name the person and the app, not the connection, so this runs in the
 * transaction that revokes it. Connecting again waits for that transaction, which holds the
 * account's row (revokeKey), so what it deletes is never the next connection's.
 */
async function forgetConnection(tx: TransactionSql, keyId: string, clientId: string) {
  const owner = tx`
    select a.personal_user_id from api_keys k join accounts a on a.id = k.account_id where k.id = ${keyId}`
  await tx`delete from auth_oauth_refresh_token where client_id = ${clientId} and user_id = (${owner})`
  await tx`delete from auth_oauth_access_token where client_id = ${clientId} and user_id = (${owner})`
  await tx`delete from auth_oauth_consent where client_id = ${clientId} and user_id = (${owner})`
  // A code's row is the authorization request as JSON, which names the client and the person.
  await tx`
    delete from auth_verification
    where position(${`"client_id":${JSON.stringify(clientId)}`} in value) > 0
      and position('"userId":' || to_json((${owner}))::text in value) > 0`
}

/** Revokes a key, and gives it as it then is. Revoked before, it is left as it was. */
export async function revokeKey(tx: TransactionSql, id: string): Promise<KeyRow> {
  // The account first, as a code exchange takes it (connectionForCode in ../oauth.ts), so an
  // app can't be making this connection again meanwhile. A first-party key has none.
  await tx`
    select 1 from accounts where id = (select account_id from api_keys where id = ${id}) for no key update`
  const [revoked] = await tx<KeyRow[]>`
    update api_keys set revoked_at = now()
    where id = ${id} and revoked_at is null
    returning ${tx(KEY_COLUMNS)}`
  if (!revoked) {
    // Revoked before: nothing to do. The app may have been connected again since.
    const [already] = await tx<KeyRow[]>`select ${tx(KEY_COLUMNS)} from api_keys where id = ${id}`
    return already
  }
  if (revoked.oauth_client_id !== null) await forgetConnection(tx, id, revoked.oauth_client_id)
  return revoked
}

function metadata() {
  return { api_version: 'v1' as const, generated_at: new Date().toISOString() }
}

/**
 * The id in the path, once the request may manage that key: made with the key itself, or
 * by Arcosmos's website for a member of the key's account. Anyone else gets the same 403
 * whether or not the id exists, so ids can't be probed.
 */
async function managedKey(c: Context<V1Env>, id: string): Promise<string> {
  // authenticate (keys.ts) has already refused a request without a good key.
  const key = c.var.apiKey!
  if (key.client && key.session) {
    const { account } = await requireViewer(c)
    const [owned] = await c.var.dbFresh()`select 1 from api_keys where id = ${id} and account_id = ${account.id}`
    if (!owned) throw new ApiError(403, 'forbidden', 'That key isn\'t one of your account\'s keys.')
    return id
  }
  if (key.id !== id) {
    throw new ApiError(403, 'forbidden', 'A key reads and revokes only itself. Send the key whose id is in the path.')
  }
  return id
}

async function keyUsage(c: Context<V1Env>, id: string): Promise<ApiKeyUsage> {
  const rows = await c.var.dbFresh()<{ method: string; route: string; requests: number; first: Date; last: Date }[]>`
    select method, route, sum(requests)::float8 as requests, min(first_at) as first, max(last_at) as last
    from api_usage_daily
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

// The key list is keyset-paginated, newest first. A cursor names the account whose keys it
// pages through and the last key of its page. The list orders on when a key was created,
// then its id. The cursor holds only the id, and the query reads that key's created_at,
// which a cursor can't hold exactly: Postgres keeps microseconds, JavaScript milliseconds.

interface Cursor<T> {
  of: string
  before: T
}

function invalidCursor(message: string) {
  return new ApiError(400, 'invalid_request', message, { target: 'query', issues: [{ path: 'cursor', message }] })
}

function encodeCursor<T>(cursor: Cursor<T>): string {
  return btoa(JSON.stringify(cursor)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** A cursor's position, checked with `valid` to the column types, so an edited cursor is a 400 rather than a SQL error. */
function decodeCursor<T>(text: string, of: string, valid: (before: unknown) => before is T, otherList: string): T {
  let cursor: Cursor<unknown>
  try {
    cursor = JSON.parse(atob(text.replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    throw invalidCursor('The cursor is not one this API issued.')
  }
  if (!valid(cursor?.before)) throw invalidCursor('The cursor is not one this API issued.')
  if (cursor.of !== of) throw invalidCursor(otherList)
  return cursor.before
}

function isKeyId(before: unknown): before is string {
  return typeof before === 'string' && z.uuid().safeParse(before).success
}

// --- Routes ---------------------------------------------------------------------------

export const apiKeys = createRouter()
  .openapi(createApiKeyRoute, async (c) => {
    const { name } = c.req.valid('json')
    const { user, account } = await requireViewer(c)
    // requireViewer checked a session, so the secret that signs sessions is set.
    const secret = await issueKey(c.env.BETTER_AUTH_SECRET!)
    const [prefix, digest] = [keyPrefix(secret), await keyDigest(secret)]
    const row = await c.var.dbFresh().begin(async (tx) => {
      // Locks the account, so two requests at once can't both pass the limit.
      const [plan] = await tx<{ name: string; max_active_keys: number }[]>`
        select p.name, p.max_active_keys
        from accounts a join plans p on p.id = a.plan_id
        where a.id = ${account.id}
        for update of a`
      // Deleted by another request since the session was checked (../account/deletion.ts).
      if (!plan) throw signInRequired('This account has been deleted.')
      // Connections (keys apps made by signing in) don't count toward the limit.
      const [{ active }] = await tx<{ active: number }[]>`
        select count(*)::int as active from api_keys
        where account_id = ${account.id} and revoked_at is null and oauth_client_id is null`
      if (active >= plan.max_active_keys) {
        throw new ApiError(409, 'key_limit_reached',
          `The account's ${plan.name} plan allows ${plan.max_active_keys} keys that aren't revoked. `
          + 'Revoke one to create another.')
      }
      const [created] = await tx<KeyRow[]>`
        insert into api_keys (name, prefix, secret_sha256, account_id, created_by)
        values (${name ?? null}, ${prefix}, ${digest}, ${account.id}, ${user.id})
        returning ${tx(KEY_COLUMNS)}`
      return created
    })
    // The body holds the key, so nothing along the way may keep a copy.
    c.header('Cache-Control', 'no-store')
    return c.json({ data: { ...apiKey(row), secret }, metadata: metadata() }, 201)
  })
  .openapi(listApiKeysRoute, async (c) => {
    const { account } = await requireViewer(c)
    const { limit, cursor } = c.req.valid('query')
    const after = cursor
      ? decodeCursor(cursor, account.id, isKeyId, 'The cursor belongs to a different account\'s keys.')
      : null
    const sql = c.var.dbFresh()
    const [rows, [counts]] = await Promise.all([
      sql<KeyRow[]>`
        select ${sql(KEY_COLUMNS)} from api_keys
        where account_id = ${account.id}
          ${after === null ? sql`` : sql`and (created_at, id) < (select created_at, id from api_keys where id = ${after})`}
        order by created_at desc, id desc
        limit ${limit + 1}`,
      sql<{ total: number; active: number; max_active_keys: number }[]>`
        select
          (select count(*)::int from api_keys where account_id = a.id) as total,
          (select count(*)::int from api_keys
           where account_id = a.id and revoked_at is null and oauth_client_id is null) as active,
          p.max_active_keys
        from accounts a join plans p on p.id = a.plan_id
        where a.id = ${account.id}`,
    ])
    const page = rows.slice(0, limit)
    const last = page.at(-1)
    return c.json({
      data: page.map(apiKey),
      metadata: {
        ...metadata(),
        account: { id: account.id, name: account.name },
        active_keys: counts.active,
        max_active_keys: counts.max_active_keys,
        page: {
          limit,
          total: counts.total,
          next_cursor: rows.length > limit && last ? encodeCursor({ of: account.id, before: last.id }) : null,
        },
      },
    }, 200)
  })
  .openapi(getApiKeyRoute, async (c) => {
    const id = await managedKey(c, c.req.valid('param').id)
    const sql = c.var.dbFresh()
    const [[row], usage] = await Promise.all([
      sql<KeyRow[]>`select ${sql(KEY_COLUMNS)} from api_keys where id = ${id}`,
      keyUsage(c, id),
    ])
    return c.json({ data: { ...apiKey(row), usage }, metadata: metadata() }, 200)
  })
  .openapi(revokeApiKeyRoute, async (c) => {
    const id = await managedKey(c, c.req.valid('param').id)
    const row = await c.var.dbFresh().begin((tx) => revokeKey(tx, id))
    return c.json({ data: apiKey(row), metadata: metadata() }, 200)
  })
