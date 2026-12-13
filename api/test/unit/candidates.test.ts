// Gaia DR4 exoplanet candidate ids, as the one-candidate route reads them. No database.
import { describe, expect, it } from 'vitest'
import { candidateId } from '../../src/v1/candidates.ts'

describe('candidateId', () => {
  it('keeps an id as ESA writes it', () => {
    expect(candidateId('Gaia-ASOI-00012')).toBe('Gaia-ASOI-00012')
    expect(candidateId('Gaia-TROI-01309')).toBe('Gaia-TROI-01309')
  })

  it('reads any case, spacing and padding', () => {
    expect(candidateId('gaia-asoi-12')).toBe('Gaia-ASOI-00012')
    expect(candidateId(' Gaia RVOI 2 ')).toBe('Gaia-RVOI-00002')
    expect(candidateId('GAIA-TROI-000063')).toBe('Gaia-TROI-00063')
    expect(candidateId('Gaia-ASOI-123456')).toBe('Gaia-ASOI-123456')
  })

  it('refuses what no candidate could be', () => {
    for (const text of ['Gaia-4', 'Gaia-BDASOI-00012', 'Kepler-22', 'Gaia-ASOI-', 'ASOI-00012']) {
      expect(candidateId(text)).toBeNull()
    }
  })
})
