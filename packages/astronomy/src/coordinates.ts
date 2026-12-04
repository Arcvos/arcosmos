// Directions on the sky and the frames they are given in. Each frame is Astropy's, defined
// as Astropy defines it, so a position converted here agrees with Astropy's SkyCoord:
//
// - ICRS, the frame every other is defined from.
// - FK5 at an equinox: the USNO Circular 179 rotation from ICRS (Astropy's B-matrix), then
//   precession from J2000 by the IAU 2006 model (ERFA's bp06).
// - Galactic: Astropy's rotation from FK5 J2000 (the north galactic pole at RA
//   192.8594812065348°, Dec 27.12825118085622°, and l = 0 at 122.9319185680026° from the
//   pole's meridian). ERFA's icrs2g uses the Hipparcos definition instead, which differs by
//   up to a few tens of milliarcseconds.
// - Supergalactic: de Vaucouleurs' rotation from Galactic (the pole at l 47.37°, b 6.32°).
// - Barycentric mean ecliptic at an equinox: ERFA's ecm06 (IAU 2006 precession and obliquity).
//
// A coordinate may carry its distance, proper motion, radial velocity and the time they hold
// at, and applySpaceMotion moves it to another time as Astropy does, through ERFA's pmsafe. It
// carries no uncertainty yet. The tests compare every frame and every motion with Astropy.
import {
  anp, bp06, c2s, ecm06, epb2jd, epj2jd, ir, type Mat3, pas, pmsafe, rx, rxp, rxr, ry, rz, s2c, seps, tr, trxp, type Vec3,
} from '@arcosmos/erfa'
import { type FormatAngleOptions, formatAngle, parseAngle } from './angles.ts'
import { QuantityParseError, UncertaintyError, UnitConversionError } from './errors.ts'
import { parseUnit } from './parse-unit.ts'
import { Quantity } from './quantity.ts'
import { type Time, time } from './time.ts'
import type { Unit } from './units.ts'

// --- Frames -----------------------------------------------------------------------------

/** The frames a coordinate may be given in, named as Astropy names them. */
export type FrameName = 'icrs' | 'fk5' | 'galactic' | 'supergalactic' | 'barycentricmeanecliptic'

/** An equinox: "J2000", "J1975.5", "B1950", or a Julian year as a number. Read on the TT scale, as Astropy reads it. */
export type Equinox = string | number

/** The two components of each frame, longitude then latitude, as Astropy names them. */
export const FRAME_COMPONENTS = {
  icrs: ['ra', 'dec'],
  fk5: ['ra', 'dec'],
  galactic: ['l', 'b'],
  supergalactic: ['sgl', 'sgb'],
  barycentricmeanecliptic: ['lon', 'lat'],
} as const satisfies Record<FrameName, readonly [string, string]>

const TAKES_EQUINOX = new Set<FrameName>(['fk5', 'barycentricmeanecliptic'])

/** An equinox as Julian or Besselian, its year, its label ("J2000") and its TT Julian date in two parts. */
interface ParsedEquinox {
  readonly label: string
  readonly jd: readonly [number, number]
}

function parseEquinox(equinox: Equinox): ParsedEquinox {
  if (typeof equinox === 'number') {
    if (!Number.isFinite(equinox)) throw new RangeError(`An equinox must be a finite year, not ${equinox}`)
    return { label: `J${equinox}`, jd: epj2jd(equinox) }
  }
  const match = /^\s*([JB])\s*(\d+(?:\.\d*)?)\s*$/.exec(equinox)
  if (!match) throw new QuantityParseError(`"${equinox}" isn't an equinox, such as "J2000" or "B1950"`)
  const year = Number(match[2])
  return match[1] === 'J'
    ? { label: `J${year}`, jd: epj2jd(year) }
    : { label: `B${year}`, jd: epb2jd(year) }
}

const J2000 = parseEquinox('J2000')

/** Astropy's rotation_matrix(angle, axis): a rotation of the frame by `deg` degrees about an axis. */
function rotation(axis: 'x' | 'y' | 'z', deg: number): Mat3 {
  const rad = deg * (Math.PI / 180)
  return axis === 'x' ? rx(rad, ir()) : axis === 'y' ? ry(rad, ir()) : rz(rad, ir())
}

/** Astropy's ICRS to FK5 J2000 matrix, from USNO Circular 179 (offsets in degrees). */
const ICRS_TO_FK5_J2000: Mat3 = (() => {
  const eta0 = -19.9 / 3600000.0
  const xi0 = 9.1 / 3600000.0
  const da0 = -22.9 / 3600000.0
  return rxr(rxr(rotation('x', -eta0), rotation('y', xi0)), rotation('z', da0))
})()

/** Astropy's FK5 J2000 to Galactic matrix. */
const FK5_J2000_TO_GALACTIC: Mat3 = rxr(
  rxr(rotation('z', 180 - 122.9319185680026), rotation('y', 90 - 27.12825118085622)),
  rotation('z', 192.8594812065348),
)

/** Astropy's Galactic to Supergalactic matrix. */
const GALACTIC_TO_SUPERGALACTIC: Mat3 = rxr(rxr(rotation('z', 90), rotation('y', 90 - 6.32)), rotation('z', 47.37))

/** FK5 precession from one equinox to another, through J2000, without frame bias (Astropy's _precession_matrix). */
function precession(from: ParsedEquinox, to: ParsedEquinox): Mat3 {
  const fromToJ2000 = tr(bp06(from.jd[0], from.jd[1])[1])
  const j2000ToTo = bp06(to.jd[0], to.jd[1])[1]
  return rxr(j2000ToTo, fromToJ2000)
}

// Astropy's path from ICRS to Galactic, step for step: ICRS to FK5 J2000 (with its precession
// from J2000 to J2000, an identity to rounding), then FK5 J2000 to Galactic (with another).
const ICRS_TO_GALACTIC = rxr(
  rxr(FK5_J2000_TO_GALACTIC, precession(J2000, J2000)),
  rxr(precession(J2000, J2000), ICRS_TO_FK5_J2000),
)

/** The matrix from ICRS to a frame, cached per frame and equinox. */
const matrices = new Map<string, Mat3>()

function icrsTo(frame: FrameName, equinox: ParsedEquinox | null): Mat3 {
  const key = `${frame}@${equinox?.label ?? ''}`
  const cached = matrices.get(key)
  if (cached) return cached
  let m: Mat3
  switch (frame) {
    case 'icrs':
      m = ir()
      break
    case 'fk5':
      m = rxr(precession(J2000, equinox ?? J2000), ICRS_TO_FK5_J2000)
      break
    case 'galactic':
      m = ICRS_TO_GALACTIC
      break
    case 'supergalactic':
      m = rxr(GALACTIC_TO_SUPERGALACTIC, ICRS_TO_GALACTIC)
      break
    case 'barycentricmeanecliptic': {
      const jd = (equinox ?? J2000).jd
      m = ecm06(jd[0], jd[1])
      break
    }
  }
  if (matrices.size >= 64) matrices.clear()
  matrices.set(key, m)
  return m
}

// --- Coordinates ------------------------------------------------------------------------

/** An angle given as a quantity, or as text parseAngle reads ("12h30m45.6s", "-12d30m45s"). */
export type AngleInput = Quantity<'angle'> | string

/**
 * A coordinate's distance and motion, any of them optional, as Astropy's SkyCoord takes them:
 * a distance (or a parallax), proper motions in the frame's own names, a radial velocity, and
 * the time they hold at (`obstime`), which applySpaceMotion needs.
 */
export interface MotionInput {
  readonly distance?: Quantity<'length'>
  /** In place of a distance: the distance is 1/parallax, the parallax in arcseconds giving parsecs. */
  readonly parallax?: Quantity<'angle'>
  readonly radialVelocity?: Quantity<'speed'>
  readonly obstime?: Time
}

/** What a coordinate is made from: its two components and proper motions, named as its frame names them. */
export type SkyCoordInput = MotionInput & (
  | {
    readonly ra: AngleInput; readonly dec: AngleInput; readonly frame?: 'icrs' | 'fk5'; readonly equinox?: Equinox
    readonly pmRaCosdec?: Quantity<'angular speed'>; readonly pmDec?: Quantity<'angular speed'>
  }
  | {
    readonly l: AngleInput; readonly b: AngleInput; readonly frame: 'galactic'
    readonly pmLCosb?: Quantity<'angular speed'>; readonly pmB?: Quantity<'angular speed'>
  }
  | {
    readonly sgl: AngleInput; readonly sgb: AngleInput; readonly frame: 'supergalactic'
    readonly pmSglCossgb?: Quantity<'angular speed'>; readonly pmSgb?: Quantity<'angular speed'>
  }
  | {
    readonly lon: AngleInput; readonly lat: AngleInput; readonly frame: 'barycentricmeanecliptic'; readonly equinox?: Equinox
    readonly pmLonCoslat?: Quantity<'angular speed'>; readonly pmLat?: Quantity<'angular speed'>
  }
)

/** The two proper-motion components of each frame, as Astropy names them (pm_ra_cosdec, pm_dec...). */
export const FRAME_PROPER_MOTIONS = {
  icrs: ['pmRaCosdec', 'pmDec'],
  fk5: ['pmRaCosdec', 'pmDec'],
  galactic: ['pmLCosb', 'pmB'],
  supergalactic: ['pmSglCossgb', 'pmSgb'],
  barycentricmeanecliptic: ['pmLonCoslat', 'pmLat'],
} as const satisfies Record<FrameName, readonly [string, string]>

/** How toString writes a coordinate, as Astropy's SkyCoord.to_string: degrees, sexagesimal degrees, or hours and degrees. */
export type SkyCoordStyle = 'decimal' | 'dms' | 'hmsdms'

const RAD: Unit<'angle'> = parseUnit('rad') as Unit<'angle'>
const DEG: Unit<'angle'> = parseUnit('deg') as Unit<'angle'>
const ARCSEC: Unit<'angle'> = parseUnit('arcsec') as Unit<'angle'>
const PC: Unit<'length'> = parseUnit('pc') as Unit<'length'>
const RAD_PER_YR: Unit<'angular speed'> = parseUnit('rad/yr') as Unit<'angular speed'>
const MAS_PER_YR: Unit<'angular speed'> = parseUnit('mas/yr') as Unit<'angular speed'>
const KM_PER_S: Unit<'speed'> = parseUnit('km/s') as Unit<'speed'>

function radians(input: AngleInput, name: string): number {
  const angle = typeof input === 'string' ? parseAngle(input) : input
  if (angle.kind !== 'angle') throw new UnitConversionError(`${name} must be an angle, not ${angle.kind}`)
  return angle.to(RAD).value
}

/** A quantity's value in a unit, refusing an uncertainty or a limit, which a coordinate can't carry yet. */
function plainValue<K extends string>(q: Quantity<K>, unit: Unit<K>, name: string): number {
  if (q.uncertainty !== null || q.limit !== null) {
    throw new UncertaintyError(`${name} has an uncertainty or is a limit, which a coordinate can't carry yet`)
  }
  if (q.kind !== unit.kind) throw new UnitConversionError(`${name} must be a quantity of ${unit.kind}, not ${q.kind}`)
  return (q as Quantity<string>).to(unit).value
}

/** A coordinate's distance and motion in the units held: pc, rad/yr, km/s. Null where not given. */
interface Motion {
  readonly distancePc: number | null
  readonly pmLonCoslat: number | null
  readonly pmLat: number | null
  readonly rv: number | null
  readonly obstime: Time | null
}

const NO_MOTION: Motion = { distancePc: null, pmLonCoslat: null, pmLat: null, rv: null, obstime: null }

/** Unit vectors east and north at a direction, the axes of a proper motion. */
function tangentBasis(lon: number, lat: number): [Vec3, Vec3] {
  const sl = Math.sin(lon)
  const cl = Math.cos(lon)
  const sb = Math.sin(lat)
  return [[-sl, cl, 0], [-sb * cl, -sb * sl, Math.cos(lat)]]
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/**
 * A direction on the sky in a frame, with its distance and motion if known:
 * `skyCoord({ ra: q(10.684, 'deg'), dec: q(41.269, 'deg') })`. Immutable. Named after Astropy's
 * SkyCoord, of which it is the part for directions and space motion.
 */
export class SkyCoord {
  readonly frame: FrameName
  /** The equinox of FK5 and ecliptic coordinates ("J2000" by default); null for the others. */
  readonly equinox: string | null
  /** @internal Longitude in radians, 0 <= lon < 2pi. */
  readonly lonRad: number
  /** @internal Latitude in radians. */
  readonly latRad: number
  /** @internal Distance, proper motion (rad/yr, the longitude's times cos(latitude)) and radial velocity. */
  readonly motion: Motion
  readonly #equinox: ParsedEquinox | null

  /** @internal Use skyCoord(). */
  constructor(frame: FrameName, lonRad: number, latRad: number, equinox: ParsedEquinox | null, motion: Motion = NO_MOTION) {
    if (!Number.isFinite(lonRad) || !Number.isFinite(latRad)) throw new RangeError('A coordinate must be finite')
    if (Math.abs(latRad) > Math.PI / 2) {
      throw new RangeError(`A latitude must be within ±90°, not ${latRad * (180 / Math.PI)}°`)
    }
    if (motion.distancePc !== null && !(motion.distancePc > 0 && Number.isFinite(motion.distancePc))) {
      throw new RangeError(`A distance must be positive and finite, not ${motion.distancePc} pc`)
    }
    this.frame = frame
    this.#equinox = equinox
    this.equinox = equinox?.label ?? null
    this.lonRad = anp(lonRad)
    this.latRad = latRad
    this.motion = motion
  }

  /**
   * The longitude component (ra, l, sgl or lon), in degrees from 0 up to 360. A longitude just
   * under 2pi can round to 360 in degrees: it wraps to 0, as Astropy's Longitude does.
   */
  get lon(): Quantity<'angle'> {
    const deg = new Quantity(this.lonRad, RAD).to(DEG)
    return deg.value >= 360 ? new Quantity(deg.value - 360, DEG) : deg
  }

  /** The latitude component (dec, b, sgb or lat), in degrees. */
  get lat(): Quantity<'angle'> {
    return new Quantity(this.latRad, RAD).to(DEG)
  }

  get ra(): Quantity<'angle'> { return this.component('ra', this.lon) }
  get dec(): Quantity<'angle'> { return this.component('dec', this.lat) }
  get l(): Quantity<'angle'> { return this.component('l', this.lon) }
  get b(): Quantity<'angle'> { return this.component('b', this.lat) }
  get sgl(): Quantity<'angle'> { return this.component('sgl', this.lon) }
  get sgb(): Quantity<'angle'> { return this.component('sgb', this.lat) }

  /** The distance, in parsecs, or null when not known. */
  get distance(): Quantity<'length'> | null {
    return this.motion.distancePc === null ? null : new Quantity(this.motion.distancePc, PC)
  }

  /** The proper motion along the longitude, times cos(latitude) (pm_ra_cosdec in ICRS), in mas/yr; null when not known. */
  get pmLonCoslat(): Quantity<'angular speed'> | null {
    return this.motion.pmLonCoslat === null ? null : new Quantity(this.motion.pmLonCoslat, RAD_PER_YR).to(MAS_PER_YR)
  }

  /** The proper motion along the latitude (pm_dec in ICRS), in mas/yr; null when not known. */
  get pmLat(): Quantity<'angular speed'> | null {
    return this.motion.pmLat === null ? null : new Quantity(this.motion.pmLat, RAD_PER_YR).to(MAS_PER_YR)
  }

  get pmRaCosdec(): Quantity<'angular speed'> | null { return this.properMotion('pmRaCosdec', this.pmLonCoslat) }
  get pmDec(): Quantity<'angular speed'> | null { return this.properMotion('pmDec', this.pmLat) }
  get pmLCosb(): Quantity<'angular speed'> | null { return this.properMotion('pmLCosb', this.pmLonCoslat) }
  get pmB(): Quantity<'angular speed'> | null { return this.properMotion('pmB', this.pmLat) }

  /** The radial velocity, in km/s, or null when not known. */
  get radialVelocity(): Quantity<'speed'> | null {
    return this.motion.rv === null ? null : new Quantity(this.motion.rv, KM_PER_S)
  }

  /** The time the position and motion hold at, or null. */
  get obstime(): Time | null {
    return this.motion.obstime
  }

  /**
   * The same direction in another frame: `c.transformTo('galactic')`,
   * `c.transformTo('fk5', { equinox: 'J1975' })`. A proper motion turns with it; the distance
   * and radial velocity don't change.
   */
  transformTo(frame: FrameName, options: { readonly equinox?: Equinox } = {}): SkyCoord {
    const equinox = frameEquinox(frame, options.equinox)
    const from = icrsTo(this.frame, this.#equinox)
    const to = icrsTo(frame, equinox)
    const [lon, lat] = c2s(rxp(to, trxp(from, s2c(this.lonRad, this.latRad))))
    let motion = this.motion
    if (motion.pmLonCoslat !== null && motion.pmLat !== null) {
      const [east, north] = tangentBasis(this.lonRad, this.latRad)
      const v: Vec3 = [
        motion.pmLonCoslat * east[0] + motion.pmLat * north[0],
        motion.pmLonCoslat * east[1] + motion.pmLat * north[1],
        motion.pmLonCoslat * east[2] + motion.pmLat * north[2],
      ]
      const turned = rxp(to, trxp(from, v))
      const [east2, north2] = tangentBasis(lon, lat)
      motion = { ...motion, pmLonCoslat: dot(turned, east2), pmLat: dot(turned, north2) }
    }
    return new SkyCoord(frame, lon, lat, equinox, motion)
  }

  get icrs(): SkyCoord { return this.transformTo('icrs') }
  /** In FK5 at J2000. */
  get fk5(): SkyCoord { return this.transformTo('fk5') }
  get galactic(): SkyCoord { return this.transformTo('galactic') }
  get supergalactic(): SkyCoord { return this.transformTo('supergalactic') }
  /** In the barycentric mean ecliptic at J2000. */
  get barycentricmeanecliptic(): SkyCoord { return this.transformTo('barycentricmeanecliptic') }

  /**
   * Where the star is at another time, by its proper motion, and its parallax and radial
   * velocity where known: Astropy's apply_space_motion, through ERFA's pmsafe. Give the new
   * time (`newObstime`, which needs this coordinate's `obstime`) or the interval (`dt`; with
   * no `obstime`, the interval is counted from J2000 and the result has none either). The
   * motion is rigorous: along a straight line in space, with the light-time and perspective
   * effects ERFA's starpm includes. Needs a proper motion, or as Astropy, a distance and a
   * radial velocity (the proper motion then taken as zero).
   *
   * Unlike Astropy, a radial velocity that wasn't given stays unknown. Astropy reports pmsafe's,
   * which for a star with no radial velocity comes from the distance pmsafe assumes, up to about
   * 1 km/s, and isn't a measurement.
   */
  applySpaceMotion(options: { readonly newObstime?: Time; readonly dt?: Quantity<'time'> }): SkyCoord {
    if ((options.newObstime === undefined) === (options.dt === undefined)) {
      throw new TypeError('Give newObstime or dt, not both')
    }
    const radialOnly = this.motion.pmLonCoslat === null && this.motion.rv !== null && this.motion.distancePc !== null
    if ((this.motion.pmLonCoslat === null || this.motion.pmLat === null) && !radialOnly) {
      throw new TypeError('Moving a coordinate needs its proper motion, or a distance and a radial velocity')
    }
    if (options.newObstime !== undefined && this.motion.obstime === null) {
      throw new TypeError('This coordinate has no obstime: give dt, the interval, rather than a new time')
    }
    let t1: Time
    let t2: Time
    let newObstime: Time | null
    if (options.dt === undefined) {
      t1 = this.motion.obstime as Time
      t2 = options.newObstime as Time
      newObstime = t2
    } else if (this.motion.obstime === null) {
      // As Astropy: with no obstime, the interval is counted from J2000, which only sets dt.
      t1 = time('J2000')
      t2 = t1.plus(options.dt)
      newObstime = null
    } else {
      t1 = this.motion.obstime
      t2 = t1.plus(options.dt)
      newObstime = t2
    }
    const icrs = this.transformTo('icrs')
    const start = radialOnly ? { ...icrs.motion, pmLonCoslat: 0, pmLat: 0 } : icrs.motion
    const [ra2, dec2, motion] = moveIcrs(icrs.lonRad, icrs.latRad, start, t1.tdb, t2.tdb)
    const moved = new SkyCoord('icrs', ra2, dec2, null, { ...motion, obstime: newObstime })
    return moved.transformTo(this.frame, this.equinox === null ? {} : { equinox: this.equinox })
  }

  /** The angle between two directions, in degrees. The other is converted to this one's frame first. */
  separation(other: SkyCoord): Quantity<'angle'> {
    const o = other.inFrameOf(this)
    return new Quantity(seps(this.lonRad, this.latRad, o.lonRad, o.latRad), RAD).to(DEG)
  }

  /** The position angle of the other direction from this one, east of north, in degrees from 0 to 360. */
  positionAngle(other: SkyCoord): Quantity<'angle'> {
    const o = other.inFrameOf(this)
    return new Quantity(anp(pas(this.lonRad, this.latRad, o.lonRad, o.latRad)), RAD).to(DEG)
  }

  /**
   * The coordinate as text, as Astropy's SkyCoord.to_string writes it: "10.6847 41.2690" in
   * the "decimal" style (with `precision: 4`), "00h42m44.3s +41d16m09s" in "hmsdms". Options
   * are formatAngle's, applied to both components.
   */
  toString(style: SkyCoordStyle = 'decimal', options: FormatAngleOptions = {}): string {
    const styles: Record<SkyCoordStyle, [FormatAngleOptions, FormatAngleOptions]> = {
      hmsdms: [{ unit: 'hourangle', pad: true }, { unit: 'deg', pad: true, alwaysSign: true }],
      dms: [{ unit: 'deg' }, { unit: 'deg' }],
      decimal: [{ unit: 'deg', decimal: true }, { unit: 'deg', decimal: true }],
    }
    const [lonOptions, latOptions] = styles[style]
    return `${formatAngle(this.lon, { ...lonOptions, ...options })} ${formatAngle(this.lat, { ...latOptions, ...options })}`
  }

  /** Its frame, components and motion in the units the getters give, and `obstime` as the Time writes itself. */
  toJSON(): Record<string, string | number | ReturnType<Time['toJSON']>> {
    const [lonName, latName] = FRAME_COMPONENTS[this.frame]
    const [pmLonName, pmLatName] = FRAME_PROPER_MOTIONS[this.frame]
    const json: Record<string, string | number | ReturnType<Time['toJSON']>> = {
      frame: this.frame,
      ...(this.equinox ? { equinox: this.equinox } : {}),
      [lonName]: this.lon.value,
      [latName]: this.lat.value,
    }
    if (this.motion.distancePc !== null) json.distance = this.motion.distancePc
    const pmLon = this.pmLonCoslat
    const pmLat = this.pmLat
    if (pmLon && pmLat) {
      json[pmLonName] = pmLon.value
      json[pmLatName] = pmLat.value
    }
    if (this.motion.rv !== null) json.radialVelocity = this.motion.rv
    if (this.motion.obstime) json.obstime = this.motion.obstime.toJSON()
    return json
  }

  private component(name: string, value: Quantity<'angle'>): Quantity<'angle'> {
    if (!(FRAME_COMPONENTS[this.frame] as readonly string[]).includes(name)) {
      const [lonName, latName] = FRAME_COMPONENTS[this.frame]
      throw new TypeError(`A ${this.frame} coordinate has ${lonName} and ${latName}, not ${name}`)
    }
    return value
  }

  private properMotion(name: string, value: Quantity<'angular speed'> | null): Quantity<'angular speed'> | null {
    if (!(FRAME_PROPER_MOTIONS[this.frame] as readonly string[]).includes(name)) {
      const [lonName, latName] = FRAME_PROPER_MOTIONS[this.frame]
      throw new TypeError(`A ${this.frame} coordinate's proper motions are ${lonName} and ${latName}, not ${name}`)
    }
    return value
  }

  private inFrameOf(target: SkyCoord): SkyCoord {
    if (this.frame === target.frame && this.equinox === target.equinox) return this
    return this.transformTo(target.frame, target.equinox === null ? {} : { equinox: target.equinox })
  }
}

/**
 * Astropy's apply_space_motion on an ICRS position and its motion, between two TDB times:
 * ERFA's pmsafe, with the proper motion in RA taken without cos(dec), a parallax of 0 where the
 * distance isn't known, and a radial velocity of 0 where it isn't. A distance or radial
 * velocity not known stays unknown.
 */
function moveIcrs(ra: number, dec: number, m: Motion, from: Time, to: Time): [number, number, Motion] {
  const pmr = (m.pmLonCoslat as number) / Math.cos(dec)
  const parallaxZero = m.distancePc === null
  const px = parallaxZero ? 0.0 : 1 / (m.distancePc as number)
  const rv = m.rv ?? 0.0
  const [ra2, dec2, pmr2, pmd2, px2, rv2, status] = pmsafe(
    ra, dec, pmr, m.pmLat as number, px, rv, from.jd1, from.jd2, to.jd1, to.jd2,
  )
  if (status < 0) throw new RangeError(`ERFA couldn't move this star (pmsafe status ${status})`)
  return [ra2, dec2, {
    distancePc: parallaxZero ? null : 1 / px2,
    pmLonCoslat: pmr2 * Math.cos(dec2),
    pmLat: pmd2,
    rv: m.rv === null ? null : rv2,
    obstime: null,
  }]
}

/** A star in ICRS as plain numbers in fixed units, for moving many at once. */
export interface StarAt {
  readonly raDeg: number
  readonly decDeg: number
  /** Proper motion in RA times cos(dec), mas/yr. */
  readonly pmRaCosdecMasYr: number
  readonly pmDecMasYr: number
  /** Null (or zero or less) when the distance isn't known. */
  readonly parallaxMas: number | null
  readonly radialVelocityKmS: number | null
}

const MAS_YR_TO_RAD_YR = MAS_PER_YR.to(RAD_PER_YR)

/**
 * Where an ICRS star is at another time: the same computation as SkyCoord.applySpaceMotion
 * (Astropy's apply_space_motion through ERFA's pmsafe), on plain numbers, for moving many stars
 * between the same two times without making a coordinate for each. A parallax of zero or
 * less counts as unknown, as no distance.
 */
export function moveStar(star: StarAt, from: Time, to: Time): StarAt {
  const plx = star.parallaxMas !== null && star.parallaxMas > 0 ? star.parallaxMas : null
  const motion: Motion = {
    distancePc: plx === null ? null : 1000 / plx,
    pmLonCoslat: star.pmRaCosdecMasYr * MAS_YR_TO_RAD_YR,
    pmLat: star.pmDecMasYr * MAS_YR_TO_RAD_YR,
    rv: star.radialVelocityKmS,
    obstime: null,
  }
  const [ra, dec, moved] = moveIcrs(star.raDeg * (Math.PI / 180), star.decDeg * (Math.PI / 180), motion, from.tdb, to.tdb)
  const raDeg = anp(ra) * (180 / Math.PI)
  return {
    raDeg: raDeg >= 360 ? raDeg - 360 : raDeg,
    decDeg: dec * (180 / Math.PI),
    pmRaCosdecMasYr: (moved.pmLonCoslat as number) / MAS_YR_TO_RAD_YR,
    pmDecMasYr: (moved.pmLat as number) / MAS_YR_TO_RAD_YR,
    parallaxMas: moved.distancePc === null ? null : 1000 / moved.distancePc,
    radialVelocityKmS: moved.rv,
  }
}

/**
 * The rotation from one frame to another, as `transformTo` turns a direction: a vector `v`
 * (a direction or a cartesian position) in `from` is `M v` in `to`, and the transpose turns it
 * back. For code that turns many positions on plain numbers, where a SkyCoord each would cost
 * too much: `frameRotation('icrs', 'galactic')` is Astropy's ICRS-to-Galactic matrix. Each
 * equinox defaults to J2000, and only FK5 and the ecliptic take one.
 */
export function frameRotation(
  from: FrameName, to: FrameName, options: { readonly fromEquinox?: Equinox; readonly toEquinox?: Equinox } = {},
): Mat3 {
  const source = icrsTo(from, frameEquinox(from, options.fromEquinox))
  return rxr(icrsTo(to, frameEquinox(to, options.toEquinox)), tr(source))
}

function frameEquinox(frame: FrameName, equinox: Equinox | undefined): ParsedEquinox | null {
  if (!TAKES_EQUINOX.has(frame)) {
    if (equinox !== undefined) throw new TypeError(`The ${frame} frame takes no equinox`)
    return null
  }
  return equinox === undefined ? J2000 : parseEquinox(equinox)
}

/**
 * A direction on the sky, and its distance and motion if given: `skyCoord({ ra: q(10.684,
 * 'deg'), dec: q(41.269, 'deg') })` (ICRS by default), `skyCoord({ ra: '00h42m44.3s', dec:
 * '+41d16m09s' })`, `skyCoord({ l: q(121.17, 'deg'), b: q(-21.57, 'deg'), frame: 'galactic' })`.
 * Proper motions come both or neither, named as the frame names them (`pmRaCosdec` and
 * `pmDec` in ICRS). A latitude beyond ±90° is refused; a longitude is wrapped into 0 to 360°.
 */
export function skyCoord(input: SkyCoordInput): SkyCoord {
  const frame: FrameName = input.frame ?? 'icrs'
  const [lonName, latName] = FRAME_COMPONENTS[frame]
  const [pmLonName, pmLatName] = FRAME_PROPER_MOTIONS[frame]
  const values = input as unknown as Record<string, unknown>
  const lon = values[lonName] as AngleInput | undefined
  const lat = values[latName] as AngleInput | undefined
  if (lon === undefined || lat === undefined) {
    throw new TypeError(`A ${frame} coordinate is made from ${lonName} and ${latName}`)
  }
  const pmLon = values[pmLonName] as Quantity<'angular speed'> | undefined
  const pmLat = values[pmLatName] as Quantity<'angular speed'> | undefined
  if ((pmLon === undefined) !== (pmLat === undefined)) {
    throw new TypeError(`Give both proper motions, ${pmLonName} and ${pmLatName}, or neither`)
  }
  if (input.distance !== undefined && input.parallax !== undefined) {
    throw new TypeError('Give a distance or a parallax, not both')
  }
  let distancePc: number | null = null
  if (input.distance !== undefined) distancePc = plainValue(input.distance, PC, 'The distance')
  else if (input.parallax !== undefined) distancePc = 1 / plainValue(input.parallax, ARCSEC, 'The parallax')
  const motion: Motion = {
    distancePc,
    pmLonCoslat: pmLon === undefined ? null : plainValue(pmLon, RAD_PER_YR, pmLonName),
    pmLat: pmLat === undefined ? null : plainValue(pmLat, RAD_PER_YR, pmLatName),
    rv: input.radialVelocity === undefined ? null : plainValue(input.radialVelocity, KM_PER_S, 'The radial velocity'),
    obstime: input.obstime ?? null,
  }
  const equinox = frameEquinox(frame, 'equinox' in input ? input.equinox : undefined)
  return new SkyCoord(frame, radians(lon, lonName), radians(lat, latName), equinox, motion)
}
