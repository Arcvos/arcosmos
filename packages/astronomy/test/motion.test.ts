// Space motion against Astropy: fixtures/astropy-motion.json, which oracle/generate_motion.py
// writes. SkyCoord.applySpaceMotion and moveStar against Astropy's apply_space_motion, and
// proper motions, distances and radial velocities carried through every frame.
//
// Astropy converts between frames and representations through Cartesian differentials, and
// this composes rotations, so the inputs ERFA's pmsafe gets differ in the last bits. Positions
// then agree within 1e-6 mas and proper motions within 1e-11 mas/yr. Where pmsafe raises a
// parallax too small for the proper motion, the raised value comes from the separation of two
// nearly equal directions, where V8's and MSVC's sin and cos differ in the last bit: those
// distances and radial velocities agree within 1e-10 of themselves.
import { describe, expect, it } from 'vitest'
import { type FrameName, type SkyCoord, q, skyCoord, moveStar, time } from '../src/index.ts'
import fixture from './fixtures/astropy-motion.json' with { type: 'json' }

const DEG = Math.PI / 180
const POSITION_MAS = 1e-6
const PM_MAS_YR = 1e-11
const PM_RELATIVE = 1e-13
const DISTANCE_RELATIVE = 1e-13
const RV_KM_S = 1e-10
/** Distances and radial velocities after pmsafe raised the parallax (status 1 with a distance given). */
const RAISED_RELATIVE = 1e-10
/** Julian days: 86 ps. */
const TIME_DAYS = 1e-15

type Names = { lon: string; lat: string; pm_lon_coslat: string; pm_lat: string }
const NAMES = fixture.meta.frames as Record<FrameName, Names>
type Values = Record<string, unknown>
type TimeEntry = { format: string; value: string | number; scale: string }

interface MotionCase {
  label: string
  input: Values
  pmsafe: { inputs: { ep1a: number; ep1b: number }; status: number }
  result: Values
  refused?: true
}
const CASES = fixture.motion as unknown as MotionCase[]

const camel = (name: string) => name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())

function timeOf(t: TimeEntry) {
  return time(t.value, { format: t.format, scale: t.scale } as Parameters<typeof time>[1])
}

/** The fixture's input as our coordinate: Astropy's names, camel-cased. */
function coordOf(input: Values, frame: FrameName, equinox: string | null): SkyCoord {
  const n = NAMES[frame]
  const args: Values = { frame, [n.lon]: q(input[n.lon] as number, 'deg'), [n.lat]: q(input[n.lat] as number, 'deg') }
  if (equinox) args.equinox = equinox
  if (input[n.pm_lon_coslat] != null) {
    args[camel(n.pm_lon_coslat)] = q(input[n.pm_lon_coslat] as number, 'mas/yr')
    args[camel(n.pm_lat)] = q(input[n.pm_lat] as number, 'mas/yr')
  }
  if (input.distance != null) args.distance = q(input.distance as number, 'pc')
  if (input.radial_velocity != null) args.radialVelocity = q(input.radial_velocity as number, 'km/s')
  if (input.obstime) args.obstime = timeOf(input.obstime as TimeEntry)
  return skyCoord(args as unknown as Parameters<typeof skyCoord>[0])
}

/** The angle between two directions in degrees, in mas (haversine, good for tiny angles). */
function offsetMas(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const a = Math.sin(((lat2 - lat1) * DEG) / 2) ** 2
    + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(((lon2 - lon1) * DEG) / 2) ** 2
  return ((2 * Math.asin(Math.sqrt(a))) / DEG) * 3.6e6
}

/** Checks our coordinate against Astropy's values in its frame's names. */
function expectCoordinate(ours: SkyCoord, theirs: Values, frame: FrameName, what: string, { raised = false } = {}) {
  const n = NAMES[frame]
  const offset = offsetMas(ours.lon.value, ours.lat.value, theirs[n.lon] as number, theirs[n.lat] as number)
  expect(offset <= POSITION_MAS, `${what}: position ${offset} mas`).toBe(true)

  const pmLon = theirs[n.pm_lon_coslat] as number | null
  const pmLat = theirs[n.pm_lat] as number | null
  if (pmLon !== null && pmLat !== null) {
    const total = Math.hypot(pmLon, pmLat)
    const ourLon = ours.pmLonCoslat?.value ?? NaN
    const ourLat = ours.pmLat?.value ?? NaN
    // The split between the two components turns with the longitude, which near a pole is
    // uncertain by a rounding over cos(latitude); at the exact pole only the total is compared.
    const lat = theirs[n.lat] as number
    const atPole = 90 - Math.abs(lat) < 1e-9
    const gap = atPole ? Math.abs(Math.hypot(ourLon, ourLat) - total) : Math.hypot(ourLon - pmLon, ourLat - pmLat)
    const allowed = PM_MAS_YR + (PM_RELATIVE * total) / (atPole ? 1 : Math.cos(lat * DEG))
    expect(gap <= allowed, `${what}: proper motion off by ${gap} mas/yr`).toBe(true)
  }

  const distance = theirs.distance as number | null
  if (distance === null) expect(ours.distance, `${what}: distance`).toBeNull()
  else {
    const gap = Math.abs((ours.distance?.value ?? NaN) / distance - 1)
    expect(gap <= (raised ? RAISED_RELATIVE : DISTANCE_RELATIVE), `${what}: distance off by ${gap} of itself`).toBe(true)
  }
}

describe('applySpaceMotion against Astropy', () => {
  const moved = CASES.filter((m) => !m.refused)
  const refused = CASES.filter((m) => m.refused)

  it(`moves ${moved.length} stars as Astropy does, in their own frames`, () => {
    for (const m of moved) {
      const input = m.input as Values
      const frame = input.frame as FrameName
      const c = coordOf(input, frame, input.equinox as string | null)
      const newObstime = input.new_obstime as TimeEntry | null
      const dt = input.dt as { value: number; unit: 's' | 'yr' } | null
      const ours = c.applySpaceMotion(newObstime ? { newObstime: timeOf(newObstime) } : { dt: q(dt!.value, dt!.unit) })
      const result = m.result as Values
      expect(ours.frame).toBe(result.frame)
      expect(ours.equinox).toBe(result.equinox)

      // pmsafe status 1 with a distance given: the parallax was raised (see the header).
      const raised = input.distance !== null && m.pmsafe.status % 2 === 1
      expectCoordinate(ours, result, frame, m.label, { raised })

      const rv = ours.radialVelocity?.value ?? null
      if (input.radial_velocity === null) {
        // Astropy reports pmsafe's radial velocity even when none was given: an artifact of the
        // distance pmsafe assumes, under 2 km/s. Ours stays unknown.
        expect(rv, `${m.label}: radial velocity`).toBeNull()
        expect(Math.abs(result.radial_velocity as number)).toBeLessThan(2)
      } else {
        const theirs = result.radial_velocity as number
        const gap = Math.abs((rv ?? NaN) - theirs)
        expect(gap <= (raised ? RAISED_RELATIVE * Math.abs(theirs) : RV_KM_S), `${m.label}: rv off by ${gap} km/s`).toBe(true)
      }

      const obstime = result.obstime as { tdb: { jd1: number; jd2: number } } | null
      if (obstime === null) expect(ours.obstime, `${m.label}: obstime`).toBeNull()
      else {
        const tdb = ours.obstime!.tdb
        const gap = Math.abs(tdb.jd1 - obstime.tdb.jd1 + (tdb.jd2 - obstime.tdb.jd2))
        expect(gap <= TIME_DAYS, `${m.label}: obstime off by ${gap} d`).toBe(true)
      }
    }
  })

  it('counts the interval in TDB from the times Astropy passed to pmsafe', () => {
    for (const m of moved) {
      const input = m.input as Values
      if (!input.obstime) continue
      const from = timeOf(input.obstime as TimeEntry).tdb
      const gap = Math.abs(from.jd1 - m.pmsafe.inputs.ep1a + (from.jd2 - m.pmsafe.inputs.ep1b))
      expect(gap <= TIME_DAYS, `${m.label}: start off by ${gap} d`).toBe(true)
    }
  })

  it(`refuses what Astropy refuses (${refused.length} cases)`, () => {
    for (const m of refused) {
      const input = m.input as Values
      const newObstime = input.new_obstime as TimeEntry | null
      const dt = input.dt as { value: number; unit: 's' | 'yr' } | null
      const c = coordOf(input, input.frame as FrameName, input.equinox as string | null)
      const options = {
        ...(newObstime ? { newObstime: timeOf(newObstime) } : {}),
        ...(dt ? { dt: q(dt.value, dt.unit) } : {}),
      }
      expect(() => c.applySpaceMotion(options), m.label).toThrow(TypeError)
    }
  })

  it('freezes a star faster than half the speed of light, as pmsafe does', () => {
    const m = moved.find((e) => e.pmsafe.status === 2)!
    expect(m).toBeDefined()
    const input = m.input as Values
    const newObstime = input.new_obstime as TimeEntry | null
    const dt = input.dt as { value: number; unit: 's' | 'yr' } | null
    const ours = coordOf(input, 'icrs', null)
      .applySpaceMotion(newObstime ? { newObstime: timeOf(newObstime) } : { dt: q(dt!.value, dt!.unit) })
    expect(ours.ra.value).toBeCloseTo(input.ra as number, 9)
    expect(ours.dec.value).toBeCloseTo(input.dec as number, 9)
    expect(ours.pmRaCosdec?.value).toBe(0)
    expect(ours.radialVelocity?.value).toBe(0)
  })
})

describe('moveStar against Astropy', () => {
  it('moves ICRS stars as applySpaceMotion does, on plain numbers', () => {
    let count = 0
    for (const m of CASES) {
      const input = m.input as Values
      if (m.refused || input.frame !== 'icrs' || input.pm_ra_cosdec === null || !input.obstime) continue
      const from = timeOf(input.obstime as TimeEntry)
      const newObstime = input.new_obstime as TimeEntry | null
      const dt = input.dt as { value: number; unit: 's' | 'yr' } | null
      const to = newObstime ? timeOf(newObstime) : from.plus(q(dt!.value, dt!.unit))
      const star = moveStar({
        raDeg: input.ra as number, decDeg: input.dec as number,
        pmRaCosdecMasYr: input.pm_ra_cosdec as number, pmDecMasYr: input.pm_dec as number,
        parallaxMas: input.distance === null ? null : 1000 / (input.distance as number),
        radialVelocityKmS: input.radial_velocity as number | null,
      }, from, to)
      const result = m.result as Values
      const offset = offsetMas(star.raDeg, star.decDeg, result.ra as number, result.dec as number)
      expect(offset <= POSITION_MAS, `${m.label}: position ${offset} mas`).toBe(true)
      const gap = Math.hypot(star.pmRaCosdecMasYr - (result.pm_ra_cosdec as number), star.pmDecMasYr - (result.pm_dec as number))
      expect(gap <= PM_MAS_YR + PM_RELATIVE * Math.hypot(result.pm_ra_cosdec as number, result.pm_dec as number), m.label).toBe(true)
      expect(star.raDeg).toBeGreaterThanOrEqual(0)
      expect(star.raDeg).toBeLessThan(360)
      expect(star.parallaxMas === null).toBe(input.distance === null)
      expect(star.radialVelocityKmS === null).toBe(input.radial_velocity === null)
      count++
    }
    expect(count).toBeGreaterThan(40)
  })

  it('takes a parallax of zero or less as unknown', () => {
    const at = { raDeg: 10, decDeg: 20, pmRaCosdecMasYr: 100, pmDecMasYr: -50, radialVelocityKmS: null }
    const from = time('J2000')
    const to = time('J2100')
    const none = moveStar({ ...at, parallaxMas: null }, from, to)
    expect(moveStar({ ...at, parallaxMas: 0 }, from, to)).toEqual(none)
    expect(moveStar({ ...at, parallaxMas: -3 }, from, to)).toEqual(none)
    expect(none.parallaxMas).toBeNull()
  })
})

describe('velocities through frames against Astropy', () => {
  it(`turns proper motions from ICRS to every frame (${fixture.transforms.length} stars)`, () => {
    for (const t of fixture.transforms) {
      const c = coordOf(t.input as Values, 'icrs', null)
      for (const [key, value] of Object.entries(t)) {
        if (key === 'label' || key === 'from' || key === 'input') continue
        const [frame, equinox] = key.split('@') as [FrameName, string | undefined]
        const ours = c.transformTo(frame, equinox ? { equinox } : {})
        const theirs = value as Values
        expectCoordinate(ours, theirs, frame, `${t.label} to ${key}`)
        const rv = theirs.radial_velocity as number | null
        if (rv === null) expect(ours.radialVelocity).toBeNull()
        else expect(Math.abs((ours.radialVelocity?.value ?? NaN) - rv) <= RV_KM_S, `${t.label} to ${key}: rv`).toBe(true)
      }
    }
  })

  it(`turns them back to ICRS (${fixture.inverse_transforms.length} stars)`, () => {
    for (const t of fixture.inverse_transforms) {
      const [frame, equinox] = t.from.split('@') as [FrameName, string | undefined]
      const ours = coordOf(t.input as Values, frame, equinox ?? null).icrs
      expectCoordinate(ours, t.icrs as Values, 'icrs', `${t.label} from ${t.from}`)
      const rv = t.icrs.radial_velocity
      if (rv === null) expect(ours.radialVelocity).toBeNull()
      else expect(Math.abs((ours.radialVelocity?.value ?? NaN) - rv) <= RV_KM_S, `${t.label} from ${t.from}: rv`).toBe(true)
    }
  })
})
