// Sign-in: Better Auth, with Google and GitHub, on the auth_ tables (db/migrations/0011).
//
// People sign in on the website, not on the API. The site relays its /auth/* paths to this
// Worker over the API service binding, with the request's own URL, so Better Auth runs here
// while its cookies belong to the site's origin (AUTH_URL): first-party cookies, never
// shared with api.arcosmos.space. Requests for /auth/* that name any other origin, such as
// the API's own, are a 404.
//
// The labs have a host of their own, labs. before the site's (labs.arcosmos.space), with a
// sign-in of its own (decided by the user on 2026-12-22): the same site relays it, and its
// cookie is that host's alone, so signing in on one host doesn't sign anyone in on the other.
// Both reach the same people: an account is one row whichever host it signed in on. Only
// the site's own origin is an authorization server for apps (oauth.ts).
//
// The site then manages keys for a signed-in person by calling /api/v1 with its own
// first-party key and the session cookie's value in X-Arcosmos-Session (v1/session.ts),
// which `sessionUser` checks here.
//
// In Workers a database connection belongs to the request that opened it, so each request
// builds its own Better Auth instance around its own connection, on the uncached database
// (HYPERDRIVE_FRESH): a session that has signed out must stop working at once.
//
// Configuration: AUTH_URL (the site's origin) in wrangler.jsonc, and the secrets
// BETTER_AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID and
// GITHUB_CLIENT_SECRET (.dev.vars locally). A provider without both of its secrets is left
// out, and without BETTER_AUTH_SECRET or AUTH_URL there is no sign-in at all. The labs' host
// may have GitHub credentials of their own, LABS_GITHUB_CLIENT_ID and LABS_GITHUB_CLIENT_SECRET:
// a GitHub OAuth app has one callback address, so the labs' callback needs an app of its own.
import { betterAuth, type BetterAuthOptions } from 'better-auth'
import { PostgresJSDialect } from 'kysely-postgres-js'
import { freshConnectionString, openDatabase, type DatabaseBindings, type Sql } from './db.ts'
import { createMcpProtectedRequestHandler, type McpProtectedRequestHandlerOptions } from '@better-auth/mcp'
import { CONNECTION_CLAIM, MCP_SCOPE, OAUTH_DISABLED_PATHS, oauthConfigured, oauthPlugins, type OAuthBindings } from './oauth.ts'
import { visitorAddress } from './v1/first-party.ts'
import type { Limiter } from './v1/rate-limit.ts'

export interface AuthBindings extends OAuthBindings {
  /** The site's origin, where people sign in: `https://arcosmos.space`, or `http://localhost:3000` locally. */
  AUTH_URL?: string
  BETTER_AUTH_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
  /** GitHub's credentials for the labs' host, where they differ from the site's. */
  LABS_GITHUB_CLIENT_ID?: string
  LABS_GITHUB_CLIENT_SECRET?: string
}

/** Where the site serves Better Auth's routes, and where this Worker answers them. */
export const AUTH_BASE = '/auth'

const snake = <const T extends string>(...fields: T[]) =>
  Object.fromEntries(fields.map((f) => [f, f.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)])) as Record<T, string>

/** The person a session belongs to, as the API needs them. */
export interface SessionUser {
  id: string
  name: string
  email: string
}

function configured(env: AuthBindings): env is AuthBindings & { AUTH_URL: string; BETTER_AUTH_SECRET: string } {
  return Boolean(env.AUTH_URL && env.BETTER_AUTH_SECRET)
}

/**
 * The labs' origin: the site's with labs. before its host, `https://labs.arcosmos.space`, or
 * `http://labs.localhost:3000` locally. The site's router reads the host the same way.
 */
export function labsOrigin(authUrl: string): string {
  const url = new URL(authUrl)
  url.hostname = `labs.${url.hostname}`
  return url.origin
}

/** Which of the two origins people sign in on a request names, or null for any other. */
function signInOrigin(env: AuthBindings, request: Request): 'site' | 'labs' | null {
  if (!env.AUTH_URL) return null
  const origin = new URL(request.url).origin
  if (origin === new URL(env.AUTH_URL).origin) return 'site'
  if (origin === labsOrigin(env.AUTH_URL)) return 'labs'
  return null
}

/**
 * Better Auth's routes the site doesn't use, answered with a 404. People sign in with a
 * provider, read their session and sign out; nothing else about an account is changed here.
 * Among these are routes that give a signed-in browser its Google or GitHub token.
 */
export const UNUSED_PATHS = [
  '/get-access-token', '/refresh-token', '/account-info', '/list-accounts', '/link-social', '/unlink-account',
  '/sign-up/email', '/sign-in/email', '/request-password-reset', '/reset-password', '/verify-password',
  '/change-password', '/send-verification-email', '/verify-email', '/change-email',
  '/update-user', '/delete-user', '/delete-user/callback',
  '/update-session', '/list-sessions', '/revoke-session', '/revoke-sessions', '/revoke-other-sessions',
]

/**
 * Better Auth's options for one request. `oauth` adds the authorization server's plugins
 * (oauth.ts), for the requests that need them: /auth/* and access tokens at /mcp. Checking a
 * session leaves them out, since each instance seeds the MCP resource when it starts: a read.
 * Exported for scripts/oauth-schema.ts, which writes the plugins' tables from them.
 *
 * `host` is where the request signs in: the site, or the labs' host, whose base URL is its
 * own (so its cookie and callbacks are) and which is no authorization server.
 */
export function authOptions(
  env: AuthBindings & { AUTH_URL: string; BETTER_AUTH_SECRET: string },
  sql: Sql,
  oauth = false,
  host: 'site' | 'labs' = 'site',
) {
  const socialProviders: BetterAuthOptions['socialProviders'] = {}
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    socialProviders.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
  }
  // The labs' host takes GitHub credentials of its own where it has them (LABS_GITHUB_*):
  // a GitHub app that lists both callbacks can serve both hosts with the site's.
  const github = host === 'labs' && env.LABS_GITHUB_CLIENT_ID && env.LABS_GITHUB_CLIENT_SECRET
    ? { clientId: env.LABS_GITHUB_CLIENT_ID, clientSecret: env.LABS_GITHUB_CLIENT_SECRET }
    : { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET }
  if (github.clientId && github.clientSecret) {
    socialProviders.github = { clientId: github.clientId, clientSecret: github.clientSecret }
  }
  return {
    appName: 'Arcosmos',
    baseURL: host === 'labs' ? labsOrigin(env.AUTH_URL) : env.AUTH_URL,
    basePath: AUTH_BASE,
    secret: env.BETTER_AUTH_SECRET,
    database: { dialect: new PostgresJSDialect({ postgres: sql }), type: 'postgres' },
    socialProviders,
    plugins: oauth && host === 'site' && oauthConfigured(env) ? oauthPlugins(env, sql) : [],
    // The JWT plugin's own route signs a session as a JWT. Only access tokens are signed here.
    disabledPaths: ['/token', ...UNUSED_PATHS, ...OAUTH_DISABLED_PATHS],
    // The tables are prefixed and snake_case, like the rest of the database.
    user: {
      modelName: 'auth_user',
      fields: snake('emailVerified', 'createdAt', 'updatedAt'),
    },
    session: {
      modelName: 'auth_session',
      fields: snake('expiresAt', 'ipAddress', 'userAgent', 'userId', 'createdAt', 'updatedAt'),
    },
    account: {
      modelName: 'auth_account',
      fields: snake(
        'accountId', 'providerId', 'userId', 'accessToken', 'refreshToken', 'idToken',
        'accessTokenExpiresAt', 'refreshTokenExpiresAt', 'createdAt', 'updatedAt',
      ),
      // Nothing reads the providers' tokens, but they are stored; encrypted, a leaked row
      // can't act on anyone's Google or GitHub account.
      encryptOAuthTokens: true,
    },
    verification: {
      modelName: 'auth_verification',
      fields: snake('expiresAt', 'createdAt', 'updatedAt'),
    },
    advanced: {
      cookiePrefix: 'arcosmos',
      // Cloudflare sets it, replacing anything a client sends. The site relays it unchanged.
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
      // The schema is the migration's. Checking it would introspect the database on every
      // request, since every request builds a new instance.
      database: { validateSchema: false },
    },
    // Better Auth's own limiter keeps its counts in memory, which a per-request instance
    // throws away. handleAuth limits sign-in traffic with a Workers binding instead.
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    databaseHooks: {
      user: {
        create: {
          // Everyone gets a personal account straight away. If this fails, the account is
          // made the first time it is needed (personalAccount is idempotent), so a failure
          // here mustn't fail the sign-in.
          after: async (user) => {
            try {
              await personalAccount(sql, user)
            } catch (err) {
              console.error('could not create the personal account', err)
            }
          },
        },
      },
    },
  } satisfies BetterAuthOptions
}

/** A Better Auth instance for one request (authOptions). */
function createAuth(
  env: AuthBindings & { AUTH_URL: string; BETTER_AUTH_SECRET: string },
  sql: Sql,
  oauth = false,
  host: 'site' | 'labs' = 'site',
) {
  return betterAuth(authOptions(env, sql, oauth, host))
}

/**
 * Answers a request for Better Auth's routes (/auth/*): signing in with a provider, its
 * callback, reading the session and signing out. Only for the site's own origin and the
 * labs' (labsOrigin).
 */
export async function handleAuth(
  request: Request,
  env: AuthBindings & DatabaseBindings & { RL_SIGN_IN: Limiter },
  ctx: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response> {
  const host = signInOrigin(env, request)
  if (!host) return new Response('Not Found', { status: 404 })
  const url = freshConnectionString(env)
  if (!configured(env) || !url) {
    return Response.json({ code: 'UNAVAILABLE', message: 'Sign-in is not configured.' }, { status: 503 })
  }
  const visitor = request.headers.get('cf-connecting-ip')
  if (visitor) {
    // Sign-in attempts per visitor address, on a binding of their own (wrangler.jsonc). An
    // IPv6 address counts as its /64, as everywhere in the API.
    const { success } = await env.RL_SIGN_IN.limit({ key: visitorAddress(visitor) ?? visitor })
    if (!success) {
      return Response.json({ code: 'TOO_MANY_REQUESTS', message: 'Too many sign-in requests. Wait a few seconds.' },
        { status: 429, headers: { 'Retry-After': '10' } })
    }
  }
  const sql = openDatabase(url)
  try {
    return await createAuth(env, sql, true, host).handler(request)
  } finally {
    ctx.waitUntil(sql.end())
  }
}

/** Who issues access tokens for /mcp: Better Auth's base URL, the site's /auth. */
export function oauthIssuer(env: { AUTH_URL: string }): string {
  return new URL(AUTH_BASE, env.AUTH_URL).href
}

/**
 * Where a client learns how to get a token for /mcp (RFC 9728): the API's
 * /.well-known/oauth-protected-resource/mcp, which MCP clients try first.
 */
export function protectedResourceMetadataUrl(env: { MCP_URL: string }): string {
  const resource = new URL(env.MCP_URL)
  return new URL(`/.well-known/oauth-protected-resource${resource.pathname}`, resource.origin).href
}

/** The protected resource metadata (RFC 9728) for /mcp, or null where OAuth isn't offered. */
export function protectedResourceMetadata(env: AuthBindings): Record<string, unknown> | null {
  if (!configured(env) || !oauthConfigured(env)) return null
  return {
    resource: env.MCP_URL,
    authorization_servers: [oauthIssuer(env)],
    scopes_supported: [MCP_SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'Arcosmos',
    resource_documentation: new URL('/docs/guides/mcp', env.AUTH_URL).href,
  }
}

/**
 * The WWW-Authenticate challenge of a 401 at /mcp. Where OAuth is offered it names the
 * protected resource metadata, which sets a client on signing in; otherwise it is bare, so
 * no client starts a flow that can't finish.
 */
export function mcpChallenge(env: AuthBindings, error?: { code: string; description: string }): string {
  if (!configured(env) || !oauthConfigured(env)) return 'Bearer'
  const params = [`resource_metadata="${protectedResourceMetadataUrl(env)}"`, `scope="${MCP_SCOPE}"`]
  if (error) params.unshift(`error="${error.code}"`, `error_description="${error.description}"`)
  return `Bearer ${params.join(', ')}`
}

/**
 * What the token check is given. Beside its documented options, the handler reads a key set
 * from a function (`jwksFetch`), cached under `jwksCacheKey` (@better-auth/mcp's
 * createProtectedRequestHandler, verifyAccessTokenRequest in @better-auth/core). Its public
 * type leaves those out; the packages are pinned to an exact version, so this can't drift.
 */
type VerifierOptions = McpProtectedRequestHandlerOptions & {
  jwksFetch: () => Promise<unknown>
  jwksCacheKey: object
}

/**
 * The cache key of the signing keys, per isolate: the verifier keeps the key set for five
 * minutes, and reads it again sooner for a token signed by a key it hasn't seen. A key per
 * request, as requireMcpAuth uses, would read them on every call to /mcp.
 *
 * Anyone can name a key that doesn't exist, so the verifier reads again for that at most once
 * in 30 seconds, which is also the longest a new signing key waits to be known
 * (JWKS_REFETCH_COOLDOWN_MS in @better-auth/core; test/unit/signing-keys.test.ts holds it).
 */
const SIGNING_KEYS = {}

/** How tokens for /mcp are checked. `read` reads the signing keys, kept under `cacheKey`. */
export function verifierOptions(
  env: { AUTH_URL: string; MCP_URL: string }, read: () => Promise<unknown>, cacheKey: object = SIGNING_KEYS,
): VerifierOptions {
  return {
    issuer: oauthIssuer(env),
    audience: env.MCP_URL,
    jwtVerifyOptions: { requiredClaims: ['azp'] },
    requiredScopes: [MCP_SCOPE],
    jwksFetch: read,
    jwksCacheKey: cacheKey,
  }
}

/**
 * Answers a request to /mcp that presents an access token rather than a key. The token must
 * be one this server signed for /mcp, unexpired, with the scope; then the connection it
 * names must still be active. `handle` is called with the connection's key id. Otherwise
 * the answer is a 401 whose challenge sends the client back to sign in (403 for a scope).
 */
export async function withAccessToken(
  request: Request,
  env: AuthBindings & DatabaseBindings,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  handle: (connection: string) => Promise<Response>,
): Promise<Response> {
  const url = freshConnectionString(env)
  if (!configured(env) || !oauthConfigured(env) || !url) {
    return Response.json({ error: { code: 'unavailable', message: 'Sign-in is not configured.' } }, { status: 503 })
  }
  // postgres.js connects on the first query, so a request whose token is refused before the
  // connection check, with the signing keys cached, opens no connection at all.
  const sql = openDatabase(url)
  try {
    // The signing keys, read in process and kept per isolate (SIGNING_KEYS).
    const options = verifierOptions(env, () => createAuth(env, sql, true).api.getJwks())
    const verify = createMcpProtectedRequestHandler(options, async (_request, claims) => {
      const connection = claims[CONNECTION_CLAIM]
      const [active] = typeof connection === 'string'
        ? await sql`select 1 from api_keys where id = ${connection} and revoked_at is null`
        : []
      if (!active) {
        const description = 'This connection was revoked. Connect Arcosmos again.'
        return Response.json({ jsonrpc: '2.0', error: { code: -32001, message: description }, id: null }, {
          status: 401,
          headers: { 'WWW-Authenticate': mcpChallenge(env, { code: 'invalid_token', description }) },
        })
      }
      return handle(connection as string)
    })
    return await verify(request)
  } finally {
    ctx.waitUntil(sql.end())
  }
}

/** Whether sign-in is configured, so sessions can be checked at all. */
export function sessionsConfigured(env: AuthBindings): boolean {
  return configured(env)
}

/**
 * The person a session belongs to, from the session cookie's value as the browser sent it
 * (signed, and possibly percent-encoded). Null when the session is unknown, expired or
 * signed out, or its signature is wrong. Never extends the session: only the browser's
 * own requests to /auth/* do, since only they can carry the cookie it would renew.
 */
export async function sessionUser(env: AuthBindings, sql: Sql, cookieValue: string): Promise<SessionUser | null> {
  if (!configured(env)) return null
  const auth = createAuth(env, sql)
  const { authCookies } = await auth.$context
  const headers = new Headers({ cookie: `${authCookies.sessionToken.name}=${cookieValue}` })
  const session = await auth.api.getSession({ headers, query: { disableRefresh: true } })
  if (!session) return null
  const { id, name, email } = session.user
  return { id, name, email }
}

/** A person's own account, as a member of it. */
export interface MemberAccount {
  id: string
  name: string
  role: 'owner' | 'member'
}

/**
 * The user's personal account, made the first time it is asked for. Safe to call at once
 * from two requests: each insert does nothing if the row is already there.
 */
export async function personalAccount(sql: Sql, user: { id: string; name: string; email: string }): Promise<MemberAccount> {
  const find = () => sql<MemberAccount[]>`
    select a.id, a.name, m.role
    from accounts a
    join account_members m on m.account_id = a.id and m.user_id = ${user.id}
    where a.personal_user_id = ${user.id}`
  const [found] = await find()
  if (found) return found
  const name = (user.name.trim() || user.email.split('@')[0] || user.email).slice(0, 100)
  await sql`
    insert into accounts (name, personal_user_id) values (${name}, ${user.id})
    on conflict (personal_user_id) do nothing`
  await sql`
    insert into account_members (account_id, user_id, role)
    select id, ${user.id}, 'owner' from accounts where personal_user_id = ${user.id}
    on conflict do nothing`
  const [account] = await find()
  return account
}
