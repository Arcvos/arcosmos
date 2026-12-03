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
// A coordinate here is a direction: no distance, proper motion or uncertainty yet, and no
// epoch, so star motion isn't applied. The tests compare every frame with Astropy.
import { anp, bp06, c2s, ecm06, epb2jd, epj2jd, ir, type Mat3, pas, rx, rxp, rxr, ry, rz, s2c, seps, tr, trxp } from '@arcosmos/erfa'
import { type FormatAngleOptions, formatAngle, parseAngle } from './angles.ts'
import { QuantityParseError, UnitConversionError } from './errors.ts'
import { parseUnit } from './parse-unit.ts'
import { Quantity } from './quantity.ts'
import type { Unit } from './units.ts'

// --- Frames -----------------------------------------------------------------------------

/** The frames a coordinate may be given in, named as Astropy names them. */
export type FrameName = 'icrs' | 'fk5' | 'galactic' | 'supergalactic' | 'barycentricmeanecliptic'

/** The frames that take an equinox. */
type EquinoxFrame = 'fk5' | 'barycentricmeanecliptic'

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

/** What a coordinate is made from: its two components, named as its frame names them. */
export type SkyCoordInput =
  | { readonly ra: AngleInput; readonly dec: AngleInput; readonly frame?: 'icrs' | 'fk5'; readonly equinox?: Equinox }
  | { readonly l: AngleInput; readonly b: AngleInput; readonly frame: 'galactic' }
  | { readonly sgl: AngleInput; readonly sgb: AngleInput; readonly frame: 'supergalactic' }
  | { readonly lon: AngleInput; readonly lat: AngleInput; readonly frame: 'barycentricmeanecliptic'; readonly equinox?: Equinox }

/** How toString writes a coordinate, as Astropy's SkyCoord.to_string: degrees, sexagesimal degrees, or hours and degrees. */
export type SkyCoordStyle = 'decimal' | 'dms' | 'hmsdms'

const RAD: Unit<'angle'> = parseUnit('rad') as Unit<'angle'>
const DEG: Unit<'angle'> = parseUnit('deg') as Unit<'angle'>

function radians(input: AngleInput, name: string): number {
  const angle = typeof input === 'string' ? parseAngle(input) : input
  if (angle.kind !== 'angle') throw new UnitConversionError(`${name} must be an angle, not ${angle.kind}`)
  return angle.to(RAD).value
}

/**
 * A direction on the sky in a frame: `skyCoord({ ra: q(10.684, 'deg'), dec: q(41.269, 'deg') })`.
 * Immutable. Named after Astropy's SkyCoord, of which it is the part for directions.
 */
export class SkyCoord {
  readonly frame: FrameName
  /** The equinox of FK5 and ecliptic coordinates ("J2000" by default); null for the others. */
  readonly equinox: string | null
  /** @internal Longitude in radians, 0 <= lon < 2pi. */
  readonly lonRad: number
  /** @internal Latitude in radians. */
  readonly latRad: number
  readonly #equinox: ParsedEquinox | null

  /** @internal Use skyCoord(). */
  constructor(frame: FrameName, lonRad: number, latRad: number, equinox: ParsedEquinox | null) {
    if (!Number.isFinite(lonRad) || !Number.isFinite(latRad)) throw new RangeError('A coordinate must be finite')
    if (Math.abs(latRad) > Math.PI / 2) {
      throw new RangeError(`A latitude must be within ±90°, not ${latRad * (180 / Math.PI)}°`)
    }
    this.frame = frame
    this.#equinox = equinox
    this.equinox = equinox?.label ?? null
    this.lonRad = anp(lonRad)
    this.latRad = latRad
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

  get ra(): Quantity<'angle'> {
    return this.component('ra', this.lon)
  }

  get dec(): Quantity<'angle'> {
    return this.component('dec', this.lat)
  }

  get l(): Quantity<'angle'> {
    return this.component('l', this.lon)
  }

  get b(): Quantity<'angle'> {
    return this.component('b', this.lat)
  }

  get sgl(): Quantity<'angle'> {
    return this.component('sgl', this.lon)
  }

  get sgb(): Quantity<'angle'> {
    return this.component('sgb', this.lat)
  }

  /** The same direction in another frame: `c.transformTo('galactic')`, `c.transformTo('fk5', { equinox: 'J1975' })`. */
  transformTo(frame: FrameName, options: { readonly equinox?: Equinox } = {}): SkyCoord {
    const equinox = frameEquinox(frame, options.equinox)
    const icrs = trxp(icrsTo(this.frame, this.#equinox), s2c(this.lonRad, this.latRad))
    const [lon, lat] = c2s(rxp(icrsTo(frame, equinox), icrs))
    return new SkyCoord(frame, lon, lat, equinox)
  }

  get icrs(): SkyCoord {
    return this.transformTo('icrs')
  }

  /** In FK5 at J2000. */
  get fk5(): SkyCoord {
    return this.transformTo('fk5')
  }

  get galactic(): SkyCoord {
    return this.transformTo('galactic')
  }

  get supergalactic(): SkyCoord {
    return this.transformTo('supergalactic')
  }

  /** In the barycentric mean ecliptic at J2000. */
  get barycentricmeanecliptic(): SkyCoord {
    return this.transformTo('barycentricmeanecliptic')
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

  toJSON(): Record<string, string | number> {
    const [lonName, latName] = FRAME_COMPONENTS[this.frame]
    return {
      frame: this.frame,
      ...(this.equinox ? { equinox: this.equinox } : {}),
      [lonName]: this.lon.value,
      [latName]: this.lat.value,
    }
  }

  private component(name: string, value: Quantity<'angle'>): Quantity<'angle'> {
    if (!(FRAME_COMPONENTS[this.frame] as readonly string[]).includes(name)) {
      const [lonName, latName] = FRAME_COMPONENTS[this.frame]
      throw new TypeError(`A ${this.frame} coordinate has ${lonName} and ${latName}, not ${name}`)
    }
    return value
  }

  private inFrameOf(target: SkyCoord): SkyCoord {
    if (this.frame === target.frame && this.equinox === target.equinox) return this
    return this.transformTo(target.frame, target.equinox === null ? {} : { equinox: target.equinox })
  }
}

function frameEquinox(frame: FrameName, equinox: Equinox | undefined): ParsedEquinox | null {
  if (!TAKES_EQUINOX.has(frame)) {
    if (equinox !== undefined) throw new TypeError(`The ${frame} frame takes no equinox`)
    return null
  }
  return equinox === undefined ? J2000 : parseEquinox(equinox)
}

/**
 * A direction on the sky: `skyCoord({ ra: q(10.684, 'deg'), dec: q(41.269, 'deg') })` (ICRS by
 * default), `skyCoord({ ra: '00h42m44.3s', dec: '+41d16m09s' })`,
 * `skyCoord({ l: q(121.17, 'deg'), b: q(-21.57, 'deg'), frame: 'galactic' })`. A latitude
 * beyond ±90° is refused; a longitude is wrapped into 0 to 360°.
 */
export function skyCoord(input: SkyCoordInput): SkyCoord {
  const frame: FrameName = input.frame ?? 'icrs'
  const [lonName, latName] = FRAME_COMPONENTS[frame]
  const values = input as unknown as Record<string, AngleInput | undefined>
  const lon = values[lonName]
  const lat = values[latName]
  if (lon === undefined || lat === undefined) {
    throw new TypeError(`A ${frame} coordinate is made from ${lonName} and ${latName}`)
  }
  const equinox = frameEquinox(frame, 'equinox' in input ? input.equinox : undefined)
  return new SkyCoord(frame, radians(lon, lonName), radians(lat, latName), equinox)
}
