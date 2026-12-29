// Signed-in people, as the website speaks for them.
//
// An account's keys are managed by its members, signed in on the website (../auth.ts).
// The site calls the API with its own first-party key and, for a signed-in visitor, their
// session cookie in X-Arcosmos-Session (first-party.ts). The routes that need a person
// check that session here, on the uncached database, so a signed-out session is refused
// at once. In phase 2 a person acts for their personal account; team accounts come later.
import { z } from '@hono/zod-openapi'
import type { Context, MiddlewareHandler } from 'hono'
import { personalAccount, sessionUser, sessionsConfigured, type MemberAccount, type SessionUser } from '../auth.ts'
import { SignInRequiredSchema } from './api-keys-schemas.ts'
import { ApiError } from './envelope.ts'
import { API_KEYS_PAGE } from './keys.ts'
import type { V1Env } from './router.ts'
import { ApiKeyRequiredSchema, InvalidApiKeySchema, commonErrors, json, rateLimitedResponse } from './schemas.ts'

/**
 * The common errors of a route that may act for a signed-in person: its 401 adds a missing
 * session. These routes manage an account, and count toward no quota (quota.ts), so their
 * only 429 is the rate limit.
 */
export const signedInErrors = {
  ...commonErrors,
  401: json(z.union([ApiKeyRequiredSchema, InvalidApiKeySchema, SignInRequiredSchema]),
    'The request sent no API key, or one that is malformed, unknown or revoked; or, from Arcosmos\'s '
    + 'website, no signed-in session.'),
  429: rateLimitedResponse,
}

const FOREIGN_KEY_VIOLATION = '23503'

/** A signed-in person, and the account they act for. */
export interface Viewer {
  user: SessionUser
  account: MemberAccount
}

export function signInRequired(message: string) {
  return new ApiError(401, 'sign_in_required', message)
}

/**
 * The person the request is made for, and their account. Throws 401 `sign_in_required`
 * when the request names no session, or one that has expired or signed out. Checked once
 * per request.
 */
export async function requireViewer(c: Context<V1Env>): Promise<Viewer> {
  const known = c.get('viewer')
  if (known) return known
  const session = c.var.apiKey?.session
  if (!session) throw signInRequired(`Sign in at ${API_KEYS_PAGE} to manage an account's keys.`)
  if (!sessionsConfigured(c.env)) throw new ApiError(503, 'unavailable', 'Sign-in is not configured.')
  const sql = c.var.dbFresh()
  const user = await sessionUser(c.env, sql, session)
  if (!user) throw signInRequired('The session has expired or was signed out. Sign in again.')
  const account = await personalAccount(sql, user).catch((err) => {
    // The person was deleted since their session was read, so no account can be made for them.
    if ((err as { code?: string }).code === FOREIGN_KEY_VIOLATION) return undefined
    throw err
  })
  if (!account) throw signInRequired('This account has been deleted.')
  const viewer = { user, account }
  c.set('viewer', viewer)
  return viewer
}

/**
 * Lets through an account's own key, or Arcosmos's website acting for someone signed in.
 * The website without a session gets a 401, before the body is read. Which account the
 * request is for: the key's, or the signed-in person's (requireViewer).
 */
export const ownKeyOrSignedIn: MiddlewareHandler<V1Env> = async (c, next) => {
  const key = c.var.apiKey
  if (key?.client && !key.session) throw signInRequired(`Sign in at ${API_KEYS_PAGE} to see your account.`)
  await next()
}

/**
 * Lets through only Arcosmos's website acting for someone signed in: their key console.
 * Checked before the body is read: any other key gets a 403, and the website without a
 * session a 401. Whether the session is live is a database read, left to the handler
 * (requireViewer), so a malformed request is a 400 without one.
 */
export const signedInOnly: MiddlewareHandler<V1Env> = async (c, next) => {
  const key = c.var.apiKey
  if (!key?.client) {
    throw new ApiError(403, 'forbidden',
      `Keys are created and listed at ${API_KEYS_PAGE}, signed in. A key can read and revoke only itself.`)
  }
  if (!key.session) throw signInRequired(`Sign in at ${API_KEYS_PAGE} to manage an account's keys.`)
  await next()
}
