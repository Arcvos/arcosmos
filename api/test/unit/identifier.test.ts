import { describe, expect, it } from 'vitest'
import { IdentifierSchema } from '../../src/v1/schemas.ts'

describe('identifiers', () => {
  it('accepts and trims a name', () => {
    expect(IdentifierSchema.parse('  Proxima Centauri ')).toBe('Proxima Centauri')
  })

  it.each([
    ['blank', '   '],
    ['too long', 'x'.repeat(201)],
    ['a control character', 'a\u0001b'],
    ['a lone surrogate', 'x\udfffy'],
  ])('rejects %s', (_, text) => {
    expect(IdentifierSchema.safeParse(text).success).toBe(false)
  })
})
