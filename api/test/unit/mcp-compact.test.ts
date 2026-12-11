// The MCP tools' summaries (src/mcp/compact.ts): which value of a quantity a summary keeps,
// and that a value keeps its uncertainty, catalog and paper as published.
import { describe, expect, it } from 'vitest'
import {
  compactUncertainty, keyIdentifiers, MAX_IDENTIFIERS, objectSummary, referenceText, valuesByQuantity,
} from '../../src/mcp/compact.ts'
import type { Measurement, ObjectResponse } from '../../src/v1/schemas.ts'

function m(quantity: string, catalog: string, value: number, extra: Partial<Measurement> = {}): Measurement {
  return { quantity, value, unit: 'mas', uncertainty: { kind: 'symmetric', value: 0.1 }, source: { catalog, release: 'r1', record: '1' }, ...extra }
}

describe('valuesByQuantity', () => {
  it('keeps one value of each quantity, in the order the quantities come, and counts the rest', () => {
    const values = valuesByQuantity([m('parallax', 'gcns', 1), m('radius', 'jmdc', 2), m('parallax', 'cns5', 3)])
    expect(Object.keys(values)).toEqual(['parallax', 'radius'])
    expect(values.parallax).toMatchObject({ value: 3, catalog: 'cns5', others: 1 })
    expect(values.radius.others).toBeUndefined()
  })

  it('prefers SIMBAD, then the archive, CNS5, JMDC and GCNS, then any other catalog in the API\'s order', () => {
    const order = ['gaia-dr4', 'gcns', 'jmdc', 'cns5', 'nasa-exoplanet-archive', 'simbad']
    for (let i = 0; i < order.length; i++) {
      const values = valuesByQuantity(order.slice(0, i + 1).map((catalog, n) => m('parallax', catalog, n)))
      expect(values.parallax.catalog).toBe(order[i])
    }
    expect(valuesByQuantity([m('x', 'hipparcos', 1), m('x', 'gaia-dr4', 2)]).x.catalog).toBe('hipparcos')
  })

  it('within a catalog, takes ESA\'s preferred value, then one with an uncertainty, then the first', () => {
    const preferred = m('radius_estimated', 'gaia-dr4', 2, { note: "A model estimate. ESA's preferred value for this source." })
    expect(valuesByQuantity([m('radius_estimated', 'gaia-dr4', 1), preferred]).radius_estimated.value).toBe(2)
    const bare = m('angular_diameter_uniform_disk', 'jmdc', 34, { uncertainty: null })
    expect(valuesByQuantity([bare, m('angular_diameter_uniform_disk', 'jmdc', 42)]).angular_diameter_uniform_disk.value).toBe(42)
    expect(valuesByQuantity([m('x', 'jmdc', 1), m('x', 'jmdc', 2)]).x.value).toBe(1)
  })

  it('keeps the value as published, with its unit, uncertainty, limit, basis, note and paper', () => {
    const values = valuesByQuantity([m('mass', 'nasa-exoplanet-archive', 1.055, {
      unit: 'M_earth',
      uncertainty: { kind: 'asymmetric', plus: 0.055, minus: -0.055 },
      limit: 'upper',
      basis: 'Msini',
      note: 'n',
      reference: { bibcode: '2025A&A...700A..11M', label: 'Suárez Mascareño et al. 2025', url: 'https://example.com' },
    })])
    expect(values.mass).toEqual({
      value: 1.055, unit: 'M_earth', uncertainty: { plus: 0.055, minus: -0.055 }, limit: 'upper', basis: 'Msini',
      quality: undefined, note: 'n', reference: 'Suárez Mascareño et al. 2025 (2025A&A...700A..11M)',
      catalog: 'nasa-exoplanet-archive', others: undefined,
    })
  })
})

describe('compactUncertainty', () => {
  it('writes a one-sigma error as a number and keeps the other kinds\' fields', () => {
    expect(compactUncertainty({ kind: 'symmetric', value: 0.83 })).toBe(0.83)
    expect(compactUncertainty({ kind: 'percentiles', p16: 1, p84: 3 })).toEqual({ p16: 1, p84: 3 })
    expect(compactUncertainty({ kind: 'error_ellipse', major: 9, minor: 5, angle_deg: 90, unit: 'mas' }))
      .toEqual({ major: 9, minor: 5, angle_deg: 90, unit: 'mas' })
    expect(compactUncertainty(null)).toBeUndefined()
  })
})

describe('referenceText', () => {
  it('names the paper by its label and bibcode, or whichever it has', () => {
    expect(referenceText({ bibcode: 'B', label: 'L' })).toBe('L (B)')
    expect(referenceText({ bibcode: 'B' })).toBe('B')
    expect(referenceText({ label: 'Calculated Value', url: 'https://example.com' })).toBe('Calculated Value')
    expect(referenceText(undefined)).toBeUndefined()
  })
})

describe('keyIdentifiers', () => {
  it('lists names first, then designations people search by, and leaves out the rest', () => {
    const ids = [
      { identifier: 'HIP 70890', namespace: 'hip' },
      { identifier: '[AOP94] 6', namespace: '[aop94]' },
      { identifier: 'Proxima Centauri', namespace: 'name' },
      { identifier: 'alf Cen C', namespace: 'bayer_flamsteed' },
    ]
    expect(keyIdentifiers(ids)).toEqual(['Proxima Centauri', 'alf Cen C', 'HIP 70890'])
  })

  it(`lists at most ${MAX_IDENTIFIERS}`, () => {
    const ids = Array.from({ length: 40 }, (_, i) => ({ identifier: `HD ${i}`, namespace: 'hd' }))
    expect(keyIdentifiers(ids)).toHaveLength(MAX_IDENTIFIERS)
  })
})

describe('objectSummary', () => {
  const answer = {
    data: {
      id: '00000000-0000-4000-8000-000000000000',
      canonical_name: 'Test',
      object_type: 'star',
      object_type_source: { catalog: 'simbad', release: 'r1' },
      position: null,
      identifiers: [{ identifier: 'Test', namespace: 'name', sources: [] }],
      relations: [],
      measurements: [m('parallax', 'gcns', 1), m('parallax', 'simbad', 2), m('radius', 'jmdc', 3)],
      derived: [],
      sources: [],
    },
    metadata: {
      api_version: 'v1',
      generated_at: '2026-12-11T00:00:00Z',
      resolution: { query: 'Test', method: 'object_id' },
      catalogs: [{ id: 'simbad', name: 'SIMBAD', provider: 'CDS', release: 'r1', license: 'ODbL', citation: 'c', homepage_url: null }],
    },
  } as unknown as ObjectResponse

  it('names the object\'s page and the catalogs with their license and citation', () => {
    const summary = objectSummary(answer)
    expect(summary.object.page).toBe('https://arcosmos.space/objects/00000000-0000-4000-8000-000000000000')
    expect(summary.catalogs).toEqual([{ id: 'simbad', name: 'SIMBAD', release: 'r1', license: 'ODbL', citation: 'c' }])
    expect(summary.values).toMatchObject({ parallax: { value: 2, others: 1 }, radius: { value: 3 } })
  })

  it('gives every value of the quantities asked for, and which quantities there are', () => {
    const summary = objectSummary(answer, ['parallax', 'mass'])
    expect(summary.values).toEqual({
      parallax: [expect.objectContaining({ value: 1, catalog: 'gcns' }), expect.objectContaining({ value: 2, catalog: 'simbad' })],
      mass: [],
    })
    expect(summary).toMatchObject({ quantities_available: ['parallax', 'radius'] })
  })
})
