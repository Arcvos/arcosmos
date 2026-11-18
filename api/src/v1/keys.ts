// API keys: their format, and how a request presents one.
//
// A key is `arc_` followed by 32 base62 characters (190 random bits), sent as
// `Authorization: Bearer <key>`. The prefix lets secret scanners recognize a leaked key.
// The database keeps only the key's SHA-256, so the full key is shown once, when it is
// created (db/migrations/0009).
//
// Every route needs a key, except the reference page and the OpenAPI document. A request
// without one is a 401 `api_key_required`; a malformed, unknown or revoked key is a 401
// `invalid_api_key`, so a client never mistakes a broken key for working access.
//
// Arcosmos's own apps call the API with first-party keys (api_keys.client), which may say
// which visitor and which app a request is for (first-party.ts).
import type { MiddlewareHandler } from 'hono'
import { ApiError } from './envelope.ts'
import {
  APP_HEADER, SESSION_HEADER, VISITOR_HEADER, appHeader, sessionHeader, visitorHeader,
} from './first-party.ts'
import { findKey, type AccountQuota } from './key-lookup.ts'
import { periodOf } from './period.ts'
import type { V1Env } from './router.ts'

const KEY_PREFIX = 'arc_'
const KEY_LENGTH = 32
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
export const KEY_PATTERN = /^arc_[0-9A-Za-z]{32}$/

/** Where people create keys, as errors and the reference name it. */
export const API_KEYS_PAGE = 'https://arcosmos.space/api-keys'

/** Where people see their account and its usage. */
export const ACCOUNT_PAGE = 'https://arcosmos.space/account'

/** Where the plans are described. */
export const PRICING_PAGE = 'https://arcosmos.space/pricing'

/** The key a request was made with, once authenticated. */
export interface RequestKey {
  id: string
  /** The first-party client the key belongs to, such as `arcosmos-web`; null for most keys. */
  client: string | null
  /** For a first-party key: the visitor the request is for, from X-Arcosmos-Visitor. */
  visitor: string | null
  /** For a first-party key: the app that made the request, from X-Arcosmos-App. */
  app: string | null
  /**
   * For a first-party key: the signed-in visitor's session cookie, from X-Arcosmos-Session.
   * Unchecked until a route needs the person it names (session.ts).
   */
  session: string | null
  /**
   * The key's account, with its plan and this month's usage (quota.ts, rate-limit.ts).
   * Null for a first-party key, which belongs to no account.
   */
  account: AccountQuota | null
}

/** A new random key. */
export function generateKey(): string {
  const chars: string[] = []
  while (chars.length < KEY_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(KEY_LENGTH * 2))) {
      // 248 is 4 * 62. Bytes from 248 up are skipped, so every character is equally likely.
      if (byte < 248 && chars.length < KEY_LENGTH) chars.push(ALPHABET[byte % 62])
    }
  }
  return KEY_PREFIX + chars.join('')
}

/** The key's SHA-256 in hex, as api_keys.secret_sha256 stores it. */
export async function keyDigest(key: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** The start of a key shown to tell keys apart: `arc_` and 6 characters. */
export function keyPrefix(key: string): string {
  return key.slice(0, KEY_PREFIX.length + 6)
}

function invalidKey(message: string) {
  return new ApiError(401, 'invalid_api_key', message)
}

/**
 * The key an Authorization header presents, or null when there is none. A blank header
 * carries no credential, so it counts as none (workerd drops an empty header anyway).
 * Anything else other than `Bearer <key>` with a well-formed key is a 401.
 */
export function presentedKey(header: string | undefined): string | null {
  if (header === undefined || header.trim() === '') return null
  const match = /^Bearer +(\S+) *$/i.exec(header)
  if (!match) throw invalidKey('Send an API key as `Authorization: Bearer <key>`.')
  if (!KEY_PATTERN.test(match[1])) {
    throw invalidKey('That is not an Arcosmos API key. A key is `arc_` followed by 32 letters and digits.')
  }
  return match[1]
}

/**
 * Middleware that requires a good key and sets `apiKey`. One indexed lookup per request,
 * on the uncached database client, so a revoked key is refused at once.
 */
export const authenticate: MiddlewareHandler<V1Env> = async (c, next) => {
  const key = presentedKey(c.req.header('authorization'))
  if (key === null) {
    throw new ApiError(401, 'api_key_required',
      `Every request needs an API key, sent as \`Authorization: Bearer <key>\`. Create one at ${API_KEYS_PAGE}.`)
  }
  const row = await findKey(c.var.dbFresh, await keyDigest(key), periodOf(new Date()))
  if (!row) throw invalidKey('Arcosmos issued no such key. Check that it was copied whole.')
  if (row.revoked_at) throw invalidKey('This API key was revoked. Create a new one.')
  // Only a first-party key speaks for its visitors; from any other key the headers are ignored.
  const firstParty = row.client !== null
  c.set('apiKey', {
    id: row.id,
    client: row.client,
    visitor: firstParty ? visitorHeader(c.req.header(VISITOR_HEADER)) : null,
    app: firstParty ? appHeader(c.req.header(APP_HEADER)) : null,
    session: firstParty ? sessionHeader(c.req.header(SESSION_HEADER)) : null,
    account: row.account,
  })
  await next()
}
