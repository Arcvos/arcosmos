import { describe, expect, it } from 'vitest'
import { ApiError } from '../../src/v1/envelope.ts'
import type { KeyRecord } from '../../src/v1/key-lookup.ts'
import { FirstPartyKeys, KEY_PATTERN, generateKey, isTagged, issueKey, keyDigest, keyPrefix, presentedKey } from '../../src/v1/keys.ts'

describe('API keys', () => {
  it('generates keys in the documented format, never the same twice', () => {
    const keys = Array.from({ length: 200 }, generateKey)
    for (const key of keys) expect(key).toMatch(KEY_PATTERN)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('uses every character of the alphabet', () => {
    const chars = new Set(Array.from({ length: 200 }, generateKey).flatMap((key) => [...key.slice(4)]))
    expect(chars.size).toBe(62)
  })

  it('tags the keys it gives out, so they are told from invented ones', async () => {
    const keys = await Promise.all(Array.from({ length: 50 }, () => issueKey('secret')))
    expect(new Set(keys).size).toBe(keys.length)
    for (const key of keys) {
      expect(key).toMatch(KEY_PATTERN)
      expect(await isTagged(key, 'secret')).toBe(true)
      expect(await isTagged(key, 'another secret')).toBe(false)
      expect(await isTagged(generateKey(), 'secret')).toBe(false)
    }
  })

  it('hashes a key with SHA-256, in hex', async () => {
    // printf 'arc_00000000000000000000000000000000' | sha256sum
    expect(await keyDigest('arc_00000000000000000000000000000000'))
      .toBe('42b6a952761c2e7cb40158dabb04f5698682175c358765e2d2ffc1aeade0da6d')
  })

  it('shows arc_ and six characters as the prefix', () => {
    expect(keyPrefix('arc_3fK9xQ2mP8vL1nR7tY4wZ6bC0dE5gH9j')).toBe('arc_3fK9xQ')
  })
})

describe('Authorization header', () => {
  const key = 'arc_3fK9xQ2mP8vL1nR7tY4wZ6bC0dE5gH9j'

  it('reads a bearer key, with any case of "Bearer"', () => {
    expect(presentedKey(`Bearer ${key}`)).toBe(key)
    expect(presentedKey(`bearer ${key}`)).toBe(key)
  })

  it('treats no header, or a blank one, as no key', () => {
    expect(presentedKey(undefined)).toBeNull()
    expect(presentedKey('')).toBeNull()
    expect(presentedKey('  ')).toBeNull()
  })

  it.each([
    ['"Bearer" alone', 'Bearer '],
    ['another scheme', `Basic ${key}`],
    ['a bare key', key],
    ['a key that is too short', 'Bearer arc_abc'],
    ['another prefix', `Bearer sk_${key.slice(4)}`],
    ['two keys', `Bearer ${key} ${key}`],
    ['"Bearer undefined"', 'Bearer undefined'],
  ])('refuses %s with 401 invalid_api_key', (_, header) => {
    let error: unknown
    try {
      presentedKey(header)
    } catch (err) {
      error = err
    }
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(401)
    expect((error as ApiError).code).toBe('invalid_api_key')
  })
})

describe('first-party keys an isolate keeps', () => {
  const site: KeyRecord = { id: 'site', client: 'arcosmos-web', revoked_at: null, account: null }
  const customer: KeyRecord = {
    id: 'customer', client: null, revoked_at: null,
    account: { id: 'account', plan: 'free', plan_name: 'Free', monthly_requests: 10_000, rate_tier: 'free', used: 12 },
  }
  /** A lookup that answers `row` and counts how often it was asked. */
  const finder = (row: KeyRecord | undefined) => {
    const find = Object.assign(async () => (find.calls++, row), { calls: 0 })
    return find
  }

  it('looks a first-party key up once a minute, not once a request', async () => {
    const keys = new FirstPartyKeys(60_000)
    const find = finder(site)
    expect(await keys.lookup('digest', 0, find)).toEqual(site)
    expect(await keys.lookup('digest', 59_999, find)).toEqual(site)
    expect(find.calls).toBe(1)
    expect(await keys.lookup('digest', 60_000, find)).toEqual(site)
    expect(find.calls).toBe(2)
  })

  it('looks a customer\'s key up every time, so its revocation and quota are current', async () => {
    const keys = new FirstPartyKeys(60_000)
    const find = finder(customer)
    await keys.lookup('digest', 0, find)
    await keys.lookup('digest', 1, find)
    expect(find.calls).toBe(2)
  })

  it('keeps neither a revoked first-party key nor an unknown one', async () => {
    const keys = new FirstPartyKeys(60_000)
    const revoked = finder({ ...site, revoked_at: new Date(0) })
    await keys.lookup('revoked', 0, revoked)
    await keys.lookup('revoked', 1, revoked)
    expect(revoked.calls).toBe(2)
    const unknown = finder(undefined)
    expect(await keys.lookup('unknown', 0, unknown)).toBeUndefined()
    await keys.lookup('unknown', 1, unknown)
    expect(unknown.calls).toBe(2)
  })

  it('forgets a key once a lookup finds it revoked', async () => {
    const keys = new FirstPartyKeys(60_000)
    await keys.lookup('digest', 0, finder(site))
    await keys.lookup('digest', 60_000, finder({ ...site, revoked_at: new Date(0) }))
    const after = finder(site)
    await keys.lookup('digest', 60_001, after)
    expect(after.calls).toBe(1)
  })
})
