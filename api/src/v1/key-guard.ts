// What keeps API keys that don't work from costing a database query each.
//
// Every key is looked up in PostgreSQL (keys.ts), so anyone could make the API query it as fast
// as they could invent keys. Guessing one is hopeless (190 random bits); the load is the harm.
//
// 1. An isolate remembers the keys it has looked up and refused, for a minute, and answers
//    them again by itself (RefusedKeys). A refused key never becomes good: a revoked one is
//    revoked for good, and nobody can have sent a new key before it existed.
// 2. Keys nobody has sent before are counted by the caller's address, on RL_BAD_KEYS, once
//    the database has said they're no good. A binding only counts when asked, so it is asked
//    only then: a request with a good key never spends the limit. Past it, the isolate stops
//    looking up strangers from that address for a minute (FloodingAddresses).
//
// An address is often shared: a university, a cloud's exit, other Workers. So past the limit
// a good key must still pass, and the API must tell it from an invented one without the
// database. It can (KnownKeys):
//
// - A key made by the API carries a tag: its last six characters are a MAC of the rest. The
//   API knows its own keys by that, one made a moment ago included.
// - Keys older than the tag are all among the oldest there are, so an isolate reads a list of
//   those, at most once a minute and only while some address is over the limit. Arcosmos's own
//   keys, which `pnpm ingest client-key` makes without a tag, are in it too.
//
// Neither lets a key in: a key that passes is looked up as always. The rest get a 429. What
// is left is that one of Arcosmos's own keys, made within the last minute, may be refused for
// that minute, if it is sent from an address over the limit.
//
// The website's requests come over a service binding, which gives no address, and its key is
// kept (FirstPartyKeys in keys.ts), so none of this touches them.
import type { Limiter } from './rate-limit.ts'

/** RL_BAD_KEYS's limit and window, as wrangler.jsonc sets them. */
export const BAD_KEYS = { limit: 30, windowSeconds: 60 }

/** How long an isolate remembers a refused key, and an address over the limit. */
export const REFUSED_TTL_MS = 60_000

/** The most refused keys, and addresses, an isolate remembers: a few hundred KB. */
const MAX_REMEMBERED = 4096

/** What was wrong with a key: Arcosmos issued none such, or it was revoked. */
export type Refusal = 'unknown' | 'revoked'

/** A map whose entries last a while and which holds at most `max`, the oldest going first. */
class Remembered<T> {
  private readonly entries = new Map<string, { value: T; until: number }>()
  private readonly max: number

  constructor(max: number) {
    this.max = max
  }

  get size(): number {
    return this.entries.size
  }

  get(key: string, now: number): T | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    if (entry.until > now) return entry.value
    this.entries.delete(key)
    return undefined
  }

  set(key: string, value: T, until: number): void {
    this.entries.delete(key)
    if (this.entries.size >= this.max) this.entries.delete(this.entries.keys().next().value!)
    this.entries.set(key, { value, until })
  }
}

/** The keys that may be good though they carry no tag: the oldest ones, and Arcosmos's own. */
export class KnownKeys {
  private list: { digests: Set<string>; readAt: number } | null = null
  private reading = false
  private readonly ttlMs: number

  constructor(ttlMs = REFUSED_TTL_MS) {
    this.ttlMs = ttlMs
  }

  /**
   * Whether the key with this digest is on the list, reading it if it's more than a minute
   * old. While another request reads the first list, true: that key is looked up.
   */
  async has(digest: string, now: number, read: () => Promise<string[]>): Promise<boolean> {
    if ((!this.list || now - this.list.readAt >= this.ttlMs) && !this.reading) {
      this.reading = true
      try {
        this.list = { digests: new Set(await read()), readAt: now }
      } finally {
        this.reading = false
      }
    }
    return this.list ? this.list.digests.has(digest) : true
  }
}

/** What an isolate knows of keys that didn't work, and of where they came from. */
export class KeyGuard {
  private readonly refused: Remembered<Refusal>
  private readonly flooding: Remembered<true>
  readonly known: KnownKeys

  constructor(max = MAX_REMEMBERED) {
    this.refused = new Remembered(max)
    this.flooding = new Remembered(max)
    this.known = new KnownKeys()
  }

  /** Why the key with this digest was refused in the last minute, or undefined if it wasn't. */
  refusal(digest: string, now: number): Refusal | undefined {
    return this.refused.get(digest, now)
  }

  /** Whether this address has sent too many keys that don't work. */
  isFlooding(address: string, now: number): boolean {
    return this.flooding.get(address, now) === true
  }

  /** Records a key the database refused, and counts it against its address, if there is one. */
  async refuse(digest: string, why: Refusal, address: string | null, limiter: Limiter, now: number): Promise<void> {
    this.refused.set(digest, why, now + REFUSED_TTL_MS)
    if (address === null) return
    const { success } = await limiter.limit({ key: address })
    if (!success) this.flooding.set(address, true, now + BAD_KEYS.windowSeconds * 1000)
  }
}
