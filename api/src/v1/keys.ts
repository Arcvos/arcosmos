// API keys: their format, and how a request presents one.
//
// A key is `arc_` followed by 32 base62 characters (190 random bits), sent as
// `Authorization: Bearer <key>`. The prefix lets secret scanners recognize a leaked key.
// The database keeps only the key's SHA-256, so the full key is shown once, when it is
// created (db/migrations/0009).
//
// A key is optional for now: a request without one is answered, but not recorded (usage.ts).
// A request that sends a key must send a good one. A malformed, unknown or revoked key is
// a 401 on every route, so a client never mistakes a broken key for working access.
import type { MiddlewareHandler } from 'hono'
import { ApiError } from './envelope.ts'
import type { V1Env } from './router.ts'

const KEY_PREFIX = 'arc_'
const KEY_LENGTH = 32
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
export const KEY_PATTERN = /^arc_[0-9A-Za-z]{32}$/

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
 * Middleware that checks the request's key, if it sent one, and sets `apiKey`. One
 * indexed lookup per request that sends a key.
 */
export const authenticate: MiddlewareHandler<V1Env> = async (c, next) => {
  const key = presentedKey(c.req.header('authorization'))
  if (key !== null) {
    const [row] = await c.var.db()<{ id: string; revoked_at: Date | null }[]>`
      select id, revoked_at from api_keys where secret_sha256 = ${await keyDigest(key)}`
    if (!row) throw invalidKey('Arcosmos issued no such key. Check that it was copied whole.')
    if (row.revoked_at) throw invalidKey('This API key was revoked. Create a new one.')
    c.set('apiKey', { id: row.id })
  }
  await next()
}
