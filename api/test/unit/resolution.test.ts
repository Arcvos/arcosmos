import { describe, expect, it } from 'vitest'
import { CITATION_FACTOR, nameOutcome, type CandidateRow } from '../../src/v1/objects.ts'

function row(name: string, more: Partial<CandidateRow> = {}): CandidateRow {
  return {
    object_id: `00000000-0000-4000-8000-${name.padStart(12, '0').slice(-12).replace(/\D/g, '0')}`,
    canonical_name: name,
    object_type: 'star',
    matched_identifier: name,
    namespace: 'name',
    confidence: 1,
    method: 'simbad_identifier',
    source_catalog_id: 'simbad',
    name_match: 2,
    letter_match: 0,
    citations: 100,
    loose: false,
    standing: 1,
    ...more,
  }
}

describe('resolving a name among candidates', () => {
  it('breaks a tie for the candidate cited at least 10 times as often, and says so', () => {
    expect(CITATION_FACTOR).toBe(10)
    const galaxy = row('1', { canonical_name: 'M 87', citations: 7986 })
    const star = row('2', { canonical_name: 'SV* M 87', citations: 4 })
    const outcome = nameOutcome('M 87', [galaxy, star])
    expect(outcome.status).toBe('resolved')
    if (outcome.status !== 'resolved' || outcome.resolution.method !== 'identifier') throw new Error()
    expect(outcome.object.canonical_name).toBe('M 87')
    expect(outcome.resolution.chosen_by).toBe('citations')
    expect(outcome.resolution.other_candidates).toEqual([expect.objectContaining({ canonical_name: 'SV* M 87', citations: 4 })])
  })

  it('stays ambiguous when the lead is under 10 times, or neither is in SIMBAD', () => {
    expect(nameOutcome('Fomalhaut b', [row('1', { citations: 323 }), row('2', { citations: 210 })]).status).toBe('ambiguous')
    expect(nameOutcome('x', [row('1', { citations: 90 }), row('2', { citations: 10 })]).status).toBe('ambiguous')
    expect(nameOutcome('x', [row('1', { citations: 100 }), row('2', { citations: 10 })]).status).toBe('resolved')
    // A candidate without a SIMBAD record counts as cited once.
    expect(nameOutcome('x', [row('1', { citations: 10 }), row('2', { citations: null })]).status).toBe('resolved')
    expect(nameOutcome('x', [row('1', { citations: 9 }), row('2', { citations: null })]).status).toBe('ambiguous')
    expect(nameOutcome('x', [row('1', { citations: null }), row('2', { citations: null })]).status).toBe('ambiguous')
  })

  it('needs no citations when one candidate is a better match', () => {
    const outcome = nameOutcome('Mu Cephei', [
      row('1', { canonical_name: 'Garnet Star', letter_match: 1, citations: 696 }),
      row('2', { canonical_name: 'MU Cep', letter_match: 0, citations: 47 }),
    ])
    if (outcome.status !== 'resolved' || outcome.resolution.method !== 'identifier') throw new Error()
    expect(outcome.resolution.chosen_by).toBeUndefined()
    expect(nameOutcome('x', [row('1', { name_match: 2, citations: 1 }), row('2', { name_match: 1, citations: 900 })]).status)
      .toBe('resolved')
  })

  it('needs no citations when one candidate stands higher', () => {
    // An empty SIMBAD record (0) beside the star, and a name curated for one object (2).
    expect(nameOutcome('alpha Aurigae', [row('1', { citations: 9 }), row('2', { standing: 0, citations: 8 })]).status)
      .toBe('resolved')
    expect(nameOutcome('30 Doradus', [row('1', { standing: 2, citations: 1290 }), row('2', { citations: 2273 })]).status)
      .toBe('resolved')
    expect(nameOutcome('x', [row('1', { citations: 9 }), row('2', { citations: 8 })]).status).toBe('ambiguous')
  })

  it('reports a loose match as such', () => {
    const outcome = nameOutcome('Stephenson 218', [row('1', { canonical_name: 'Stephenson 2-18', loose: true, name_match: 0 })])
    if (outcome.status !== 'resolved' || outcome.resolution.method !== 'identifier') throw new Error()
    expect(outcome.resolution.match).toBe('loose')
  })
})
