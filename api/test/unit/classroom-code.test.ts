import { describe, expect, it } from 'vitest'
import { newCode } from '../../src/classroom/professor.ts'
import { code } from '../../src/classroom/schemas.ts'

describe('a student link\'s code', () => {
  it('is eight letters and digits, none that reads as another', () => {
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^[a-hj-km-np-z2-9]{8}$/)
  })

  it('is read however it was typed', () => {
    for (const typed of ['k7qm-r2xd', 'K7QM-R2XD', ' k7qmr2xd ', 'k7qm r2xd']) {
      expect(code.parse(typed)).toBe('k7qmr2xd')
    }
  })
})
