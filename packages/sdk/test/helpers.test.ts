import { q, skyCoord as coordinate, time } from '@arcosmos/astronomy'
import { describe, expect, it } from 'vitest'
import { type Schemas, quantity, skyCoord } from '../src/index.ts'

const source = { catalog: 'gaia-dr3', release: 'DR3', record: '5853498713190525696' }

// Proxima Centauri's parallax and position as GET /objects/{identifier} gives them (Gaia DR3).
const parallax: Schemas['Measurement'] = {
  quantity: 'parallax', value: 768.0665391873573, unit: 'mas',
  uncertainty: { kind: 'symmetric', value: 0.04990433 }, source,
}
const position: Schemas['Position'] = {
  ra: 217.39232147200883, dec: -62.67607511676666, unit: 'deg', frame: 'ICRS', epoch: 2016,
  uncertainty: null, source,
}

describe('quantity', () => {
  it('keeps the value, unit and uncertainty', () => {
    const p = quantity(parallax)
    expect([p.value, p.unit.toString(), p.sigma]).toEqual([768.0665391873573, 'mas', 0.04990433])
    expect(quantity(parallax, 'angle').valueIn('arcsec')).toBeCloseTo(0.7680665391873573, 15)
  })

  it('checks the kind it is asked for', () => {
    expect(() => quantity(parallax, 'length')).toThrow(/angle, not length/)
  })

  it('keeps asymmetric errors and limits', () => {
    const radius = quantity({
      value: 1.2, unit: 'R_earth', uncertainty: { kind: 'asymmetric', plus: 0.2, minus: -0.1 }, limit: 'upper',
    })
    expect([radius.uncertainty, radius.limit]).toEqual([{ kind: 'asymmetric', plus: 0.2, minus: -0.1 }, 'upper'])
  })

  it('keeps the error ellipse of a SIMBAD proper motion', () => {
    const pmRa: Schemas['Measurement'] = {
      quantity: 'proper_motion_ra', value: -3781.741, unit: 'mas/yr',
      uncertainty: { kind: 'error_ellipse', major: 1.5, minor: 1.2, angle_deg: 90, unit: 'mas/yr' },
      source: { catalog: 'simbad', release: '2026-12-01', record: '1076714' },
    }
    const pm = quantity(pmRa, 'angular speed').to('arcsec/yr')
    expect(pm.value).toBeCloseTo(-3.781741, 15)
    expect(pm.uncertainty).toEqual({ kind: 'error_ellipse', major: 1.5 * 0.001, minor: 1.2 * 0.001, angle_deg: 90 })
    expect(pm.sigma).toBeNull()
  })

  it('refuses a label', () => {
    expect(() => quantity({ value: 'M5.5Ve', unit: null })).toThrow(/label/)
  })
})

describe('skyCoord', () => {
  it('is the position in ICRS at its epoch', () => {
    const c = skyCoord(position)
    // Through radians and back, so to the last bit or so.
    expect(c.frame).toBe('icrs')
    expect(c.ra.value).toBeCloseTo(position.ra, 12)
    expect(c.dec.value).toBeCloseTo(position.dec, 12)
    expect([c.obstime!.scale, c.obstime!.jyear]).toEqual(['tt', 2016])
  })

  it('turns to other frames as @arcosmos/astronomy does', () => {
    const expected = coordinate({ ra: q(position.ra, 'deg'), dec: q(position.dec, 'deg') }).galactic
    const galactic = skyCoord(position).galactic
    expect([galactic.l.value, galactic.b.value]).toEqual([expected.l.value, expected.b.value])
  })

  it('takes a motion, to move the star', () => {
    const motion = {
      pmRaCosdec: q(-3781.741, 'mas/yr'), pmDec: q(769.465, 'mas/yr'), parallax: q(768.0665, 'mas'),
      radialVelocity: q(-21.94, 'km/s'),
    }
    const later = skyCoord(position, motion).applySpaceMotion({ newObstime: time('J2026') })
    const expected = coordinate({
      ra: q(position.ra, 'deg'), dec: q(position.dec, 'deg'), ...motion, obstime: time(2016, { format: 'jyear' }),
    }).applySpaceMotion({ newObstime: time('J2026') })
    expect([later.ra.value, later.dec.value]).toEqual([expected.ra.value, expected.dec.value])
    expect(later.dec.value - position.dec).toBeCloseTo((769.465 * 10) / 3.6e6, 5)
  })

  it('has no obstime when the epoch is not stated', () => {
    expect(skyCoord({ ...position, epoch: null }).obstime).toBeNull()
  })

  it('refuses a frame that is not ICRS, or none', () => {
    expect(() => skyCoord({ ...position, frame: 'FK4' })).toThrow(/FK4, not ICRS/)
    expect(() => skyCoord({ ...position, frame: null })).toThrow(/not stated/)
  })
})
