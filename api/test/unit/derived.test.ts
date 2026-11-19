import { describe, expect, it } from 'vitest'
import {
  AU_KM, SOLAR_RADIUS_KM, derivedValues, radiusDiameter, radiusFromAngularDiameter, radiusParallax,
} from '../../src/v1/derived.ts'
import type { Measurement } from '../../src/v1/schemas.ts'

const jmdc = { catalog: 'jmdc', release: '2026-11-19', record: 'HD29139' }

function m(quantity: string, value: number, error: number | null, catalog = 'jmdc', more: Partial<Measurement> = {}): Measurement {
  return {
    quantity, value, unit: 'mas',
    uncertainty: error === null ? null : { kind: 'symmetric', value: error },
    source: catalog === 'jmdc' ? jmdc : { catalog, release: '2026-10-14', record: '1' },
    ...more,
  }
}

/** One JMDC row's measurements: its limb-darkened and uniform-disk diameters, sharing one error. */
function row(ld: number | null, ud: number | null, error: number | null): Measurement[] {
  return [
    ...(ld === null ? [] : [m('angular_diameter_limb_darkened', ld, error)]),
    ...(ud === null ? [] : [m('angular_diameter_uniform_disk', ud, error)]),
  ]
}

const SIMBAD_PLX = m('parallax', 48.94, 0.77, 'simbad')

describe('radius from angular diameter and parallax', () => {
  it('computes R = theta / parallax * au / (2 R_sun), with first-order errors', () => {
    const rows = [row(21.099, 19.626, 0.211), [SIMBAD_PLX]]
    const r = radiusFromAngularDiameter(rows)!
    const value = (21.099 / 48.94) * AU_KM / (2 * SOLAR_RADIUS_KM)
    expect(r.value).toBeCloseTo(value, 12)
    expect(r.value).toBeCloseTo(46.35, 2)
    expect(r.unit).toBe('R_sun')
    expect(r.method).toBe('angular_diameter_and_parallax')
    expect(r.uncertainty).toEqual({ kind: 'symmetric', value: value * Math.hypot(0.211 / 21.099, 0.77 / 48.94) })
    expect(r.inputs).toEqual([rows[0][0], SIMBAD_PLX])
    expect(AU_KM / (2 * SOLAR_RADIUS_KM)).toBeCloseTo(107.516, 3)
  })

  it('takes the most precise limb-darkened diameter, the first of equals', () => {
    const precise = row(20.21, 19.6, 0.29) // 1.43%
    const first = row(21.099, 19.626, 0.211) // 1.00%
    const equal = row(42.198, 39.252, 0.422) // 1.00%, later
    expect(radiusDiameter([precise, first, equal])).toBe(first[0])
  })

  it('skips diameters without an error, and limb-darkened values outside 1 to 1.2 times their uniform disk', () => {
    expect(radiusDiameter([row(12.21, 19.689, 0.196)])).toBeNull() // smaller than the uniform disk
    expect(radiusDiameter([row(1.029, 3.857, 0.006)])).toBeNull() // a ratio in the diameter column
    expect(radiusDiameter([row(19.9, 13.0, 0.2)])).toBeNull() // 1.53 times
    expect(radiusDiameter([row(20, 18, null)])).toBeNull()
    expect(radiusDiameter([row(20, 18, 0)])).toBeNull()
    expect(radiusDiameter([row(null, 18, 0.2)])).toBeNull()
    // A row with no uniform disk can't be checked against one, and counts.
    const alone = row(43.15, null, 0.5)
    expect(radiusDiameter([alone])).toBe(alone[0])
    // The bounds hold whatever the order: a rejected row's more precise value doesn't win.
    const good = row(21.099, 19.626, 0.211)
    expect(radiusDiameter([row(12.21, 19.689, 0.05), good])).toBe(good[0])
  })

  it('skips a value its authors revised later, as JMDC\'s note says', () => {
    const noted = (note: string) => row(6.12, 5.85, 0.1).map((x) => ({ ...x, note }))
    const later = row(5.993, 5.823, 0.108)
    expect(radiusDiameter([noted('In 1974MNRAS.167..121H with markedly (2.5 sigma) different values'), later]))
      .toBe(later[0])
    expect(radiusDiameter([noted('See values Updated in 1974MNRAS.167..121H')])).toBeNull()
    // Other notes citing a publication don't count.
    const cited = noted('Limb-Darkening correction from 1999AJ....118.3032N')
    expect(radiusDiameter([cited, later])).toBe(cited[0])
  })

  it('checks a limb-darkened diameter against its own row only', () => {
    const rows = [row(20, null, 0.2), row(null, 30, 0.2)]
    expect(radiusDiameter(rows)).toBe(rows[0][0])
  })

  it('prefers SIMBAD\'s parallax, else the most precise, and needs parallax >= 5 sigma', () => {
    const cns5 = m('parallax', 49.0, 0.1, 'cns5')
    const gcns = m('parallax', 49.1, 0.05, 'gcns')
    expect(radiusParallax([cns5, SIMBAD_PLX, gcns])).toBe(SIMBAD_PLX)
    expect(radiusParallax([cns5, gcns])).toBe(gcns)

    const poorSimbad = m('parallax', 1.65, 0.45, 'simbad') // 3.7 sigma
    expect(radiusParallax([poorSimbad])).toBeNull()
    expect(radiusParallax([poorSimbad, cns5])).toBe(cns5)
    expect(radiusParallax([m('parallax', 5, 1, 'simbad')])).not.toBeNull() // exactly 5 sigma
    expect(radiusParallax([m('parallax', -2, 0.1, 'simbad'), m('parallax', 10, null, 'cns5')])).toBeNull()
    expect(radiusParallax([m('parallax', 10, 0.1, 'simbad', { limit: 'upper' })])).toBeNull()
    expect(radiusParallax([m('parallax', 10, 0.1, 'simbad', { unit: 'arcsec' })])).toBeNull()
  })

  it('gives nothing without both a diameter and a parallax', () => {
    expect(radiusFromAngularDiameter([row(21.099, 19.626, 0.211)])).toBeNull()
    expect(radiusFromAngularDiameter([[SIMBAD_PLX]])).toBeNull()
    expect(derivedValues([[SIMBAD_PLX], [m('radius', 45.1, 0.1, 'nasa-exoplanet-archive', { unit: 'R_sun' })]]))
      .toEqual([])
  })
})
