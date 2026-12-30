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
// A key that doesn't work costs one lookup, and an address that keeps sending such keys is
// soon refused without one (key-guard.ts). A good key is never refused for it.
//
// Arcosmos's own apps call the API with first-party keys (api_keys.client), which may say
// which visitor and which app a request is for (first-party.ts).
import type { Context, MiddlewareHandler } from 'hono'
import { ApiError } from './envelope.ts'
import {
  APP_HEADER, SESSION_HEADER, VISITOR_HEADER, appHeader, sessionHeader, visitorAddress, visitorHeader,
} from './first-party.ts'
import { BAD_KEYS, KeyGuard, type Refusal } from './key-guard.ts'
import { findKey, findKeyById, untaggedKeys, type AccountQuota, type KeyRecord } from './key-lookup.ts'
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

/** The terms of service, which using the API agrees to. */
export const TERMS_PAGE = 'https://arcosmos.space/terms'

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

/** How many of a key's last characters are its tag (issueKey). */
const TAG_LENGTH = 6

/** The tag of a key's other characters: a MAC under the Worker's secret, in the key's alphabet. */
async function tagOf(body: string, secret: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, encoder.encode(`arcosmos api key: ${body}`)))
  return Array.from({ length: TAG_LENGTH }, (_, i) => ALPHABET[mac.getUint32(i * 4) % 62]).join('')
}

/**
 * A new key to give someone. Its last six characters are a tag of the other 26 (154 random
 * bits), so the API can tell a key it made from an invented one without the database
 * (key-guard.ts). The tag proves nothing else: every key is looked up. `secret` is
 * BETTER_AUTH_SECRET; keys tagged under an earlier one work as those made before tags do.
 */
export async function issueKey(secret: string): Promise<string> {
  const body = generateKey().slice(0, -TAG_LENGTH)
  return body + await tagOf(body, secret)
}

/** Whether a key carries the tag issueKey gives. */
export async function isTagged(key: string, secret: string): Promise<boolean> {
  return await tagOf(key.slice(0, -TAG_LENGTH), secret) === key.slice(-TAG_LENGTH)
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

/** How long an isolate keeps a first-party key it has looked up (FirstPartyKeys). */
export const FIRST_PARTY_TTL_MS = 60_000

/**
 * The first-party keys an isolate has looked up lately, by digest, so the site's requests
 * don't each cost a database query. Without it, every request the response cache answers
 * still read the key from PostgreSQL, so a spike of visitors on one page reached the
 * database however well it was cached.
 *
 * Only first-party keys are kept: they belong to no account, so the row holds no usage to
 * go stale, and only Arcosmos creates them, so there are a handful. A customer's key is read
 * on every request, so it is refused the moment it is revoked and its quota is current. A
 * revoked first-party key (`pnpm ingest client-key` rotating one) is still accepted for up to
 * FIRST_PARTY_TTL_MS by an isolate that kept it.
 */
export class FirstPartyKeys {
  private readonly kept = new Map<string, { row: KeyRecord; until: number }>()
  private readonly ttlMs: number

  constructor(ttlMs = FIRST_PARTY_TTL_MS) {
    this.ttlMs = ttlMs
  }

  /** The key with this digest: as kept, if it was looked up within the TTL, else from `find`. */
  async lookup(digest: string, now: number, find: () => Promise<KeyRecord | undefined>): Promise<KeyRecord | undefined> {
    const kept = this.kept.get(digest)
    if (kept && kept.until > now) return kept.row
    const row = await find()
    if (row?.client && !row.revoked_at) this.kept.set(digest, { row, until: now + this.ttlMs })
    else this.kept.delete(digest)
    return row
  }
}

const firstPartyKeys = new FirstPartyKeys()
const guard = new KeyGuard()

function refusedKey(why: Refusal) {
  return invalidKey(why === 'revoked'
    ? 'This API key was revoked. Create a new one.'
    : 'Arcosmos issued no such key. Check that it was copied whole.')
}

/**
 * Refuses a key from an address that has sent too many that don't work, without looking it
 * up, unless it may be a good one (key-guard.ts).
 */
async function admitKey(c: Context<V1Env>, key: string, digest: string, now: number): Promise<void> {
  const secret = c.env.BETTER_AUTH_SECRET
  // Without a secret no key is tagged, so a new one couldn't be told from an invented one.
  if (!secret || await isTagged(key, secret)) return
  if (await guard.known.has(digest, now, () => untaggedKeys(c.var.dbFresh))) return
  throw new ApiError(429, 'rate_limited',
    `Too many requests from this address sent API keys that don't work, and this key isn't one Arcosmos knows. `
    + `Check the key, wait ${BAD_KEYS.windowSeconds} seconds, then try again.`,
    undefined, { 'Retry-After': String(BAD_KEYS.windowSeconds) })
}

/** The key each request the API makes for a connection acts as, keyed by the request (actAs). */
const actingKeys = new WeakMap<Request, string>()

/**
 * Makes a request the API sends itself act as a key, by its id: how /mcp calls the routes
 * for an OAuth client's connection (oauth.ts), whose token isn't a key and isn't passed on.
 * Kept beside the request rather than in a header, so no client can claim it.
 */
export function actAs(request: Request, keyId: string): Request {
  actingKeys.set(request, keyId)
  return request
}

/**
 * Middleware that requires a good key and sets `apiKey`. One indexed lookup per request,
 * on the uncached database client, so a revoked key is refused at once; a first-party key
 * is looked up once a minute per isolate instead (FirstPartyKeys), and so is one that was
 * refused (key-guard.ts).
 */
export const authenticate: MiddlewareHandler<V1Env> = async (c, next) => {
  const now = Date.now()
  const acting = actingKeys.get(c.req.raw)
  let row: KeyRecord | undefined
  if (acting !== undefined) {
    row = await findKeyById(c.var.dbFresh, acting, periodOf(new Date(now)))
  } else {
    const key = presentedKey(c.req.header('authorization'))
    if (key === null) {
      throw new ApiError(401, 'api_key_required',
        `Every request needs an API key, sent as \`Authorization: Bearer <key>\`. Create one at ${API_KEYS_PAGE}.`)
    }
    const digest = await keyDigest(key)
    const refused = guard.refusal(digest, now)
    if (refused) throw refusedKey(refused)
    // Cloudflare sets the header, replacing anything a client sends. The website's requests,
    // over a service binding, have none, and are never refused for it.
    const address = visitorAddress(c.req.header('cf-connecting-ip') ?? '')
    row = await firstPartyKeys.lookup(digest, now, async () => {
      if (address !== null && guard.isFlooding(address, now)) await admitKey(c, key, digest, now)
      return findKey(c.var.dbFresh, digest, periodOf(new Date(now)))
    })
    if (!row || row.revoked_at) {
      await guard.refuse(digest, row ? 'revoked' : 'unknown', address, c.env.RL_BAD_KEYS, now)
    }
  }
  if (!row) throw refusedKey('unknown')
  if (row.revoked_at) throw refusedKey('revoked')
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
