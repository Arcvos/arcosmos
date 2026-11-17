import { describe, expect, it } from 'vitest'
import { ApiError } from '../../src/v1/envelope.ts'
import { appHeader, visitorAddress, visitorHeader } from '../../src/v1/first-party.ts'

describe('visitor addresses', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['010.0.0.1', '10.0.0.1'],
    ['2001:db8:85a3::8a2e:370:7334', '2001:db8:85a3:0::/64'],
    ['2001:0DB8:0000:0000:0000:0000:0000:0001', '2001:db8:0:0::/64'],
    ['2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::', '2001:db8:1:2::/64'],
    ['::1', '0:0:0:0::/64'],
    ['::', '0:0:0:0::/64'],
    ['fe80::1', 'fe80:0:0:0::/64'],
    ['::ffff:192.0.2.1', '192.0.2.1'],
    ['0:0:0:0:0:ffff:c000:201', '192.0.2.1'],
    ['64:ff9b::192.0.2.1', '64:ff9b:0:0::/64'],
  ])('counts %s as %s', (address, visitor) => {
    expect(visitorAddress(address)).toBe(visitor)
  })

  it('counts every address in one /64 as one visitor', () => {
    expect(visitorAddress('2a02:8070:1:2:3:4:5:6')).toBe(visitorAddress('2a02:8070:1:2:ffff:ffff:ffff:ffff'))
    expect(visitorAddress('2a02:8070:1:2::')).not.toBe(visitorAddress('2a02:8070:1:3::'))
  })

  it.each([
    '', 'localhost', '1.2.3', '1.2.3.4.5', '256.1.1.1', '1.2.3.-4', '1:2:3:4:5:6:7', '1:2:3:4:5:6:7:8:9',
    '1::2::3', ':1:2:3:4:5:6:7', '12345::', 'g::1', '1.2.3.4::', '::1.2.3.4:5', '2001:db8::/64', 'fe80::1%eth0',
    '::ffff:1.2.3.256',
  ])('refuses %j', (text) => {
    expect(visitorAddress(text)).toBeNull()
  })
})

describe('first-party headers', () => {
  it('reads a visitor and an app, and none when the header is missing or blank', () => {
    expect(visitorHeader(' 2001:db8:1:2::9 ')).toBe('2001:db8:1:2::/64')
    expect(visitorHeader(undefined)).toBeNull()
    expect(visitorHeader('  ')).toBeNull()
    expect(appHeader('system')).toBe('system')
    expect(appHeader('api-keys')).toBe('api-keys')
    expect(appHeader(undefined)).toBeNull()
  })

  it.each([
    () => visitorHeader('not an address'),
    () => appHeader('Lookup'),
    () => appHeader('9lives'),
    () => appHeader('a'.repeat(33)),
    () => appHeader('look up'),
  ])('refuses a malformed header with 400 invalid_request (%#)', (read) => {
    try {
      read()
      expect.fail('expected a 400')
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError)
      expect((err as ApiError).status).toBe(400)
      expect((err as ApiError).code).toBe('invalid_request')
    }
  })
})
