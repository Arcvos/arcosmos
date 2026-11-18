// Sign-in: Better Auth, with Google and GitHub, on the auth_ tables (db/migrations/0011).
//
// People sign in on the website, not on the API. The site relays its /auth/* paths to this
// Worker over the API service binding, with the request's own URL, so Better Auth runs here
// while its cookies belong to the site's origin (AUTH_URL): first-party cookies, never
// shared with api.arcosmos.space. Requests for /auth/* that name any other origin, such as
// the API's own, are a 404.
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
// out, and without BETTER_AUTH_SECRET or AUTH_URL there is no sign-in at all.
import { betterAuth, type BetterAuthOptions } from 'better-auth'
import { PostgresJSDialect } from 'kysely-postgres-js'
import { freshConnectionString, openDatabase, type DatabaseBindings, type Sql } from './db.ts'
import type { Limiter } from './v1/rate-limit.ts'

export interface AuthBindings {
  /** The site's origin, where people sign in: `https://arcosmos.space`, or `http://localhost:3000` locally. */
  AUTH_URL?: string
  BETTER_AUTH_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
}

/** Where the site serves Better Auth's routes, and where this Worker answers them. */
export const AUTH_BASE = '/auth'

/** Sign-in attempts per visitor address, per window of RL_VISITOR (10 s). */
const AUTH_LIMIT_PREFIX = 'auth'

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

function createAuth(env: AuthBindings & { AUTH_URL: string; BETTER_AUTH_SECRET: string }, sql: Sql) {
  const socialProviders: BetterAuthOptions['socialProviders'] = {}
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    socialProviders.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
  }
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
    socialProviders.github = { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET }
  }
  return betterAuth({
    appName: 'Arcosmos',
    baseURL: env.AUTH_URL,
    basePath: AUTH_BASE,
    secret: env.BETTER_AUTH_SECRET,
    database: { dialect: new PostgresJSDialect({ postgres: sql }), type: 'postgres' },
    socialProviders,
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
  })
}

/**
 * Answers a request for Better Auth's routes (/auth/*): signing in with a provider, its
 * callback, reading the session and signing out. Only for the site's own origin.
 */
export async function handleAuth(
  request: Request,
  env: AuthBindings & DatabaseBindings & { RL_VISITOR: Limiter },
  ctx: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response> {
  if (!env.AUTH_URL || new URL(request.url).origin !== new URL(env.AUTH_URL).origin) {
    return new Response('Not Found', { status: 404 })
  }
  const url = freshConnectionString(env)
  if (!configured(env) || !url) {
    return Response.json({ code: 'UNAVAILABLE', message: 'Sign-in is not configured.' }, { status: 503 })
  }
  const visitor = request.headers.get('cf-connecting-ip')
  if (visitor) {
    const { success } = await env.RL_VISITOR.limit({ key: `${AUTH_LIMIT_PREFIX}:${visitor}` })
    if (!success) {
      return Response.json({ code: 'TOO_MANY_REQUESTS', message: 'Too many sign-in requests. Wait a few seconds.' },
        { status: 429, headers: { 'Retry-After': '10' } })
    }
  }
  const sql = openDatabase(url)
  try {
    return await createAuth(env, sql).handler(request)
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
