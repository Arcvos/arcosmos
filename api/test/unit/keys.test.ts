import { describe, expect, it } from 'vitest'
import { ApiError } from '../../src/v1/envelope.ts'
import { KEY_PATTERN, generateKey, keyDigest, keyPrefix, presentedKey } from '../../src/v1/keys.ts'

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
