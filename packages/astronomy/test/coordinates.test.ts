// Coordinates and angle text against Astropy: fixtures/astropy-coords.json, which
// oracle/generate_coords.py writes. Positions agree within 1e-12 degrees on the sky (Astropy
// applies each step of a transform in turn; this composes them, which differs in the last
// bits), and angle text exactly.
import { c2s, s2c, seps } from '@arcosmos/erfa'
import { describe, expect, it } from 'vitest'
import {
  type FrameName, type Mat3, type Quantity, QuantityParseError, type SkyCoord, type Vec3, formatAngle, frameRotation,
  parseAngle, q, skyCoord,
} from '../src/index.ts'
import fixture from './fixtures/astropy-coords.json' with { type: 'json' }
import { expectClose } from './helpers.ts'

const DEG = Math.PI / 180
const SKY_TOLERANCE_DEG = 1e-12

/** "fk5@J1975" as a frame and an equinox. */
function frameOf(key: string): { frame: FrameName; equinox?: string } {
  const [frame, equinox] = key.split('@') as [FrameName, string | undefined]
  return equinox ? { frame, equinox } : { frame }
}

/** The angle between our coordinate and Astropy's, in degrees. */
function offsetDeg(ours: SkyCoord, lon: number, lat: number): number {
  return seps(ours.lonRad, ours.latRad, lon * DEG, lat * DEG) / DEG
}

function componentsOf(values: Record<string, number>): [number, number] {
  const [lon = NaN, lat = NaN] = Object.values(values)
  return [lon, lat]
}

describe('frames against Astropy', () => {
  it(`transforms ICRS to every frame (${fixture.transforms.length} directions)`, () => {
    for (const entry of fixture.transforms) {
      const c = skyCoord({ ra: q(entry.icrs.ra, 'deg'), dec: q(entry.icrs.dec, 'deg') })
      for (const [key, value] of Object.entries(entry)) {
        if (key === 'label' || key === 'icrs' || key === 'galactic_erfa') continue
        const { frame, equinox } = frameOf(key)
        const ours = c.transformTo(frame, equinox ? { equinox } : {})
        const [lon, lat] = componentsOf(value as unknown as Record<string, number>)
        const offset = offsetDeg(ours, lon, lat)
        expect(offset <= SKY_TOLERANCE_DEG, `${entry.label ?? JSON.stringify(entry.icrs)} to ${key}: ${offset} deg`).toBe(true)
        expect(ours.lon.value).toBeGreaterThanOrEqual(0)
        expect(ours.lon.value).toBeLessThan(360)
      }
    }
  })

  it('transforms back to ICRS from Galactic, FK5 and the ecliptic', () => {
    for (const entry of fixture.inverse_transforms) {
      const { frame, equinox } = frameOf(entry.from)
      const [lon, lat] = componentsOf(entry.coords as unknown as Record<string, number>)
      const names = Object.keys(entry.coords)
      const input = { [names[0] ?? 'lon']: q(lon, 'deg'), [names[1] ?? 'lat']: q(lat, 'deg'), frame, ...(equinox ? { equinox } : {}) }
      const ours = skyCoord(input as unknown as Parameters<typeof skyCoord>[0]).icrs
      const offset = offsetDeg(ours, entry.icrs.ra, entry.icrs.dec)
      expect(offset <= SKY_TOLERANCE_DEG, `${entry.label} from ${entry.from}: ${offset} deg`).toBe(true)
    }
  })

  it('records how far Astropy\'s Galactic frame is from ERFA\'s Hipparcos one', () => {
    let largest = 0
    for (const entry of fixture.transforms) {
      const astropy = skyCoord({ l: q(entry.galactic.l, 'deg'), b: q(entry.galactic.b, 'deg'), frame: 'galactic' })
      largest = Math.max(largest, offsetDeg(astropy, entry.galactic_erfa.l, entry.galactic_erfa.b) * 3.6e6)
    }
    // Tens of milliarcseconds, as the module's notes say.
    expect(largest).toBeGreaterThan(10)
    expect(largest).toBeLessThan(50)
  })
})

describe('frameRotation, for plain vectors', () => {
  const turn = (m: Mat3, v: Vec3): Vec3 => [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ]

  it(`turns ICRS into every frame as Astropy does (${fixture.transforms.length} directions)`, () => {
    for (const entry of fixture.transforms) {
      const icrs = s2c(entry.icrs.ra * DEG, entry.icrs.dec * DEG)
      for (const [key, value] of Object.entries(entry)) {
        if (key === 'label' || key === 'icrs' || key === 'galactic_erfa') continue
        const { frame, equinox } = frameOf(key)
        const [lonRad, latRad] = c2s(turn(frameRotation('icrs', frame, equinox ? { toEquinox: equinox } : {}), icrs))
        const [lon, lat] = componentsOf(value as unknown as Record<string, number>)
        const offset = seps(lonRad, latRad, lon * DEG, lat * DEG) / DEG
        expect(offset <= SKY_TOLERANCE_DEG, `${JSON.stringify(entry.icrs)} to ${key}: ${offset} deg`).toBe(true)
      }
    }
  })

  it('is the same matrix SkyCoord uses, and its transpose turns back', () => {
    const toGalactic = frameRotation('icrs', 'galactic')
    const back = frameRotation('galactic', 'icrs')
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(back[i]?.[j]).toBe(toGalactic[j]?.[i])
    const c = skyCoord({ ra: q(217.39232147200883, 'deg'), dec: q(-62.67607511676666, 'deg') })
    const [l, b] = c2s(turn(toGalactic, s2c(c.lonRad, c.latRad)))
    expect(seps(l, b, c.galactic.lonRad, c.galactic.latRad) / DEG).toBeLessThan(1e-13)
    const fk5 = frameRotation('fk5', 'fk5', { fromEquinox: 'J1975', toEquinox: 'J2000' })
    const v = turn(fk5, s2c(1, 0.5))
    const expected = skyCoord({ ra: q(1, 'rad'), dec: q(0.5, 'rad'), frame: 'fk5', equinox: 'J1975' }).transformTo('fk5')
    expect(seps(...c2s(v), expected.lonRad, expected.latRad) / DEG).toBeLessThan(1e-13)
  })

  it('refuses an equinox for a frame that takes none', () => {
    expect(() => frameRotation('icrs', 'galactic', { toEquinox: 'J2000' })).toThrow(/takes no equinox/)
  })
})

describe('separations and position angles against Astropy', () => {
  it(`agrees for ${fixture.separations.length} pairs`, () => {
    for (const pair of fixture.separations) {
      const a = skyCoord({ ra: q(pair.a.ra, 'deg'), dec: q(pair.a.dec, 'deg') })
      const b = skyCoord({ ra: q(pair.b.ra, 'deg'), dec: q(pair.b.dec, 'deg') })
      expectClose(a.separation(b).value, pair.separation, `${pair.label} separation`, { relative: 1e-14, absolute: 1e-13 })
      // Position angles are ill-conditioned at the poles and for antipodal points: compare
      // them modulo 360°, and to the precision their geometry allows.
      const pa = a.positionAngle(b).value
      const diff = Math.abs(((pa - pair.position_angle + 540) % 360) - 180)
      const tolerance = pair.separation < 1e-6 || pair.separation > 179.9999 ? 1e-3 : 1e-9
      expect(diff <= tolerance, `${pair.label} position angle: ${pa} vs ${pair.position_angle}`).toBe(true)
    }
  })
})

describe('angle text against Astropy', () => {
  it(`reads what Astropy reads (${fixture.angle_parsing.length} strings)`, () => {
    for (const c of fixture.angle_parsing) {
      const hint = c.unit ?? undefined
      if ('refused' in c && c.refused) {
        expect(() => parseAngle(c.string, hint), `"${c.string}" should be refused`).toThrow(QuantityParseError)
        continue
      }
      const angle = parseAngle(c.string, hint)
      const unit = c.angle_unit ?? 'deg'
      expectClose((angle as Quantity).valueIn(unit), c.value ?? NaN, `"${c.string}" (${hint ?? 'no hint'}) in ${unit}`)
      expectClose(angle.valueIn('deg'), c.deg ?? NaN, `"${c.string}" in degrees`)
      if (Object.is(c.value, -0)) expect(Object.is(angle.value, -0), `"${c.string}" is -0`).toBe(true)
    }
  })

  it(`writes what Astropy writes (${fixture.angle_formatting.length} cases)`, () => {
    for (const c of fixture.angle_formatting) {
      const { unit, sep, precision, alwayssign, pad } = c.options
      const text = formatAngle(q(c.value, unit).as('angle'), {
        unit,
        ...(sep === null ? {} : { sep }),
        ...(precision === null ? {} : { precision }),
        alwaysSign: alwayssign,
        pad,
      })
      expect(text, `${c.label}: ${c.value} ${unit} ${JSON.stringify(c.options)}`).toBe(c.string)
    }
  })
})
