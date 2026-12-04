// Times: an instant in a time scale, held as Astropy holds it, as two numbers whose sum is a
// Julian date: a whole day and a fraction within half a day. Every step follows Astropy's
// Time, so the same input gives the same two numbers:
//
// - Scales: UTC, TAI, TT, TDB, TCG and TCB, converted through ERFA's functions along
//   Astropy's paths (UTC to TT goes through TAI; TT to TCB through TDB), renormalizing after.
//   TDB − TT is ERFA's dtdb at the geocenter, as Astropy computes it with no location. UT1,
//   which needs Earth orientation data, isn't here yet.
// - Formats: Julian and modified Julian dates, Julian and Besselian years ("J2000.5",
//   "B1950"), Unix time, and ISO text ("2000-01-01T12:00:00.000").
// - Arithmetic on a UTC time happens in TAI, so a leap second counts as the second it is.
//
// Leap seconds are ERFA's table (@arcosmos/erfa's dat): the last was at the end of 2016. ERFA
// calls UTC more than five years past its release (2023) dubious, since a leap second could
// be announced; Astropy warns then, and this library carries on as Astropy does.
import {
  DJM0, d2dtf, dtdb, dtf2d, epb, epb2jd, epj, epj2jd, taitt, taiutc, tcbtdb, tcgtt, tdbtcb, tdbtt, tttai, tttcg,
  tttdb, utctai,
} from '@arcosmos/erfa'
import { pythonFixed } from './angles.ts'
import { TimeParseError, UncertaintyError, UnitConversionError } from './errors.ts'
import { parseUnit } from './parse-unit.ts'
import { Quantity } from './quantity.ts'
import type { Unit } from './units.ts'

/** The time scales, named as Astropy names them. */
export type TimeScale = 'utc' | 'tai' | 'tt' | 'tdb' | 'tcg' | 'tcb'

/** The formats a time is read from and written in, named as Astropy names them. */
export type TimeFormat = 'jd' | 'mjd' | 'jyear' | 'byear' | 'unix' | 'iso' | 'isot' | 'jyear_str' | 'byear_str'

const SCALES: readonly TimeScale[] = ['utc', 'tai', 'tt', 'tdb', 'tcg', 'tcb']

/** Astropy's default scale for each format. */
const DEFAULT_SCALE: Record<TimeFormat, TimeScale> = {
  jd: 'utc', mjd: 'utc', unix: 'utc', iso: 'utc', isot: 'utc', jyear: 'tt', byear: 'tt', jyear_str: 'tt', byear_str: 'tt',
}

// --- Two-number arithmetic (astropy.time.utils) -----------------------------------------

/** a + b as a sum and its rounding error, exactly (Shewchuk's two-sum). */
function twoSum(a: number, b: number): [number, number] {
  const x = a + b
  let eb = x - a
  let ea = x - eb
  eb = b - eb
  ea = a - ea
  return [x, ea + eb]
}

/** Splits a into two halves whose product terms are exact (Dekker). */
function split(a: number): [number, number] {
  const c = 134217729.0 * a
  const abig = c - a
  const ah = c - abig
  return [ah, a - ah]
}

/** a × b as a product and its rounding error, exactly. */
function twoProduct(a: number, b: number): [number, number] {
  const x = a * b
  const [ah, al] = split(a)
  const [bh, bl] = split(b)
  const y1 = ah * bh
  let y = x - y1
  const y2 = al * bh
  y -= y2
  const y3 = ah * bl
  y -= y3
  const y4 = al * bl
  y = y4 - y
  return [x, y]
}

/** NumPy's round: to the nearest whole number, an exact half to even. */
function roundHalfEven(x: number): number {
  const f = Math.floor(x)
  const d = x - f
  if (d < 0.5) return f
  if (d > 0.5) return f + 1
  return f % 2 === 0 ? f : f + 1
}

/**
 * Astropy's day_frac: val1 + val2 (times factor, or divided by divisor) as a whole day and a
 * fraction within half a day, the sum kept to twice double precision.
 */
export function dayFrac(val1: number, val2: number, { factor, divisor }: { factor?: number; divisor?: number } = {}): [number, number] {
  let [sum12, err12] = twoSum(val1, val2)
  if (factor !== undefined) {
    let carry: number
    ;[sum12, carry] = twoProduct(sum12, factor)
    carry += err12 * factor
    ;[sum12, err12] = twoSum(sum12, carry)
  }
  if (divisor !== undefined) {
    const q1 = sum12 / divisor
    const [p1, p2] = twoProduct(q1, divisor)
    const [d1, d2first] = twoSum(sum12, -p1)
    let d2 = d2first
    d2 += err12
    d2 -= p2
    const q2 = (d1 + d2) / divisor
    ;[sum12, err12] = twoSum(q1, q2)
  }
  let day = roundHalfEven(sum12)
  const [frac0, check] = twoSum(sum12 - day, err12)
  const excess = frac0 * Math.sign(check) !== 0.5 ? roundHalfEven(frac0) : roundHalfEven(frac0 + 2 * check)
  day += excess
  let frac = sum12 - day
  frac += err12
  return [day, frac]
}

// --- Scale conversions (astropy.time.core) ----------------------------------------------

/** Astropy's MULTI_HOPS: the scales passed through between two others, keyed by the sorted pair. */
const MULTI_HOPS: Record<string, readonly TimeScale[]> = {
  'tai,tcb': ['tt', 'tdb'],
  'tai,tcg': ['tt'],
  'tai,tdb': ['tt'],
  'tcb,tcg': ['tdb', 'tt'],
  'tcb,tt': ['tdb'],
  'tcb,utc': ['tdb', 'tt', 'tai'],
  'tcg,tdb': ['tt'],
  'tcg,utc': ['tt', 'tai'],
  'tdb,utc': ['tt', 'tai'],
  'tt,utc': ['tai'],
}

/** The path from one scale to another, both ends included, as Astropy takes it. */
function scalePath(from: TimeScale, to: TimeScale): TimeScale[] {
  const sorted = [from, to].sort() as [TimeScale, TimeScale]
  const path = [sorted[0], ...(MULTI_HOPS[sorted.join(',')] ?? []), sorted[1]]
  return sorted[0] === from ? path : path.reverse()
}

/** Throws for ERFA's error statuses; a dubious-year warning (1) passes, as in Astropy. */
function checked<T extends readonly number[]>(result: readonly [...T, number], what: string): T {
  const status = result[result.length - 1] as number
  if (status < 0) throw new RangeError(`ERFA refused ${what} (status ${status}): the date is outside its range`)
  return result.slice(0, -1) as unknown as T
}

/**
 * Astropy's _get_delta_tdb_tt: TDB − TT in seconds at the geocenter, from the TT (or TDB)
 * date given, with UT approximated by UTC.
 */
function deltaTdbTt(jd1: number, jd2: number): number {
  let [n1, n2] = checked<[number, number]>(tttai(jd1, jd2), 'TT to TAI')
  ;[n1, n2] = checked<[number, number]>(taiutc(n1, n2), 'TAI to UTC')
  const ut = dayFrac(n1 - 0.5, n2)[1]
  return dtdb(jd1, jd2, ut, 0.0, 0.0, 0.0)
}

interface Converted {
  readonly jd: [number, number]
  readonly deltaTdbTt: number | null
}

/** One hop of a conversion, through ERFA's function for it. */
function hop(from: TimeScale, to: TimeScale, jd1: number, jd2: number, delta: number | null): Converted {
  const pair = `${from}${to}`
  const tdbDelta = () => delta ?? deltaTdbTt(jd1, jd2)
  switch (pair) {
    case 'utctai': return { jd: checked<[number, number]>(utctai(jd1, jd2), 'UTC to TAI'), deltaTdbTt: delta }
    case 'taiutc': return { jd: checked<[number, number]>(taiutc(jd1, jd2), 'TAI to UTC'), deltaTdbTt: delta }
    case 'taitt': return { jd: checked<[number, number]>(taitt(jd1, jd2), 'TAI to TT'), deltaTdbTt: delta }
    case 'tttai': return { jd: checked<[number, number]>(tttai(jd1, jd2), 'TT to TAI'), deltaTdbTt: delta }
    case 'tttcg': return { jd: checked<[number, number]>(tttcg(jd1, jd2), 'TT to TCG'), deltaTdbTt: delta }
    case 'tcgtt': return { jd: checked<[number, number]>(tcgtt(jd1, jd2), 'TCG to TT'), deltaTdbTt: delta }
    case 'tdbtcb': return { jd: checked<[number, number]>(tdbtcb(jd1, jd2), 'TDB to TCB'), deltaTdbTt: delta }
    case 'tcbtdb': return { jd: checked<[number, number]>(tcbtdb(jd1, jd2), 'TCB to TDB'), deltaTdbTt: delta }
    case 'tttdb': {
      const d = tdbDelta()
      return { jd: checked<[number, number]>(tttdb(jd1, jd2, d), 'TT to TDB'), deltaTdbTt: d }
    }
    case 'tdbtt': {
      const d = tdbDelta()
      return { jd: checked<[number, number]>(tdbtt(jd1, jd2, d), 'TDB to TT'), deltaTdbTt: d }
    }
    default:
      throw new Error(`No conversion from ${from} to ${to}`)
  }
}

/** Astropy's _set_scale: hop by hop along the path, then renormalized. */
function convert(from: TimeScale, to: TimeScale, jd1: number, jd2: number, delta: number | null): Converted {
  if (from === to) return { jd: [jd1, jd2], deltaTdbTt: delta }
  const path = scalePath(from, to)
  let jd: [number, number] = [jd1, jd2]
  let d = delta
  for (let i = 0; i + 1 < path.length; i++) {
    const step = hop(path[i] as TimeScale, path[i + 1] as TimeScale, jd[0], jd[1], d)
    jd = step.jd
    d = step.deltaTdbTt
  }
  return { jd: dayFrac(jd[0], jd[1]), deltaTdbTt: d }
}

// --- Reading ----------------------------------------------------------------------------

/** "2000-01-01", "2000-01-01 12:00", "2000-01-01T12:00:00.123", optionally ending in Z (UTC). */
const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:([ T])(\d{1,2}):(\d{1,2})(?::(\d{1,2})(\.\d*)?)?)?(Z)?$/
// As Astropy: J or B in either case, then what Python's float() reads, spaces around it allowed.
const EPOCH = /^([JjBb])\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)\s*$/

/** The two parts of a date from ISO text, by ERFA's dtf2d in the given scale. */
function readIso(text: string, scale: TimeScale): { jd: [number, number]; format: 'iso' | 'isot'; separator: boolean } {
  const match = ISO.exec(text)
  if (!match) throw new TimeParseError(`"${text}" isn't a time Astropy reads, such as "2000-01-01T12:00:00"`)
  const [, y, mo, d, sep, h = '0', mi = '0', s = '0', frac, z] = match
  if (z && scale !== 'utc') throw new TimeParseError(`"${text}" ends in Z, which means UTC, but the scale is ${scale}`)
  // Astropy reads a trailing point ("12:00:00.") as no fraction.
  const seconds = Number(s) + (frac && frac !== '.' ? Number(frac) : 0)
  const [d1, d2, status] = dtf2d(scale.toUpperCase(), Number(y), Number(mo), Number(d), Number(h), Number(mi), seconds)
  if (status < 0) {
    const field = ['', 'year', 'month', 'day', 'hour', 'minute', 'second'][-status] ?? 'field'
    throw new TimeParseError(`"${text}" has an impossible ${field}`)
  }
  return { jd: dayFrac(d1, d2), format: sep === 'T' ? 'isot' : 'iso', separator: sep !== undefined }
}

/** A Julian or Besselian year as text: "J2000", "J2000.5", "B1950.0". */
function readEpoch(text: string): { jd: [number, number]; format: 'jyear_str' | 'byear_str' } {
  const match = EPOCH.exec(text)
  if (!match) throw new TimeParseError(`"${text}" isn't an epoch, such as "J2000" or "B1950"`)
  const year = Number(match[2])
  const julian = match[1]?.toUpperCase() === 'J'
  const [a, b] = julian ? epj2jd(year) : epb2jd(year)
  return { jd: dayFrac(a, b), format: julian ? 'jyear_str' : 'byear_str' }
}

/** Astropy's Unix epoch, 1970-01-01 00:00:00 UTC, as it holds it. */
let unixEpoch: [number, number] | null = null
function unixEpochJd(): [number, number] {
  unixEpoch ??= readIso('1970-01-01 00:00:00', 'utc').jd
  return unixEpoch
}

// --- Times ------------------------------------------------------------------------------

/** How a time is made from a number: its format and scale, and an optional second part. */
export interface TimeOptions {
  /** How to read a number: required for numbers, inferred for text. */
  readonly format?: TimeFormat
  /** The time scale. Default: Astropy's for the format (UTC, or TT for years). */
  readonly scale?: TimeScale
  /** Decimal places of seconds (ISO) or of the year (J and B text). Default 3. */
  readonly precision?: number
}

export type TimeInput = string | number | readonly [number, number] | Date

/**
 * An instant in a time scale: `time('2000-01-01T12:00:00', { scale: 'tt' })`,
 * `time(2451545.0, { format: 'jd', scale: 'tt' })`, `time('J2000')`. Immutable; named after
 * Astropy's Time and held as it holds one.
 */
export class Time {
  readonly scale: TimeScale
  /** The format it was made in, which value and toString write. */
  readonly format: TimeFormat
  /** Decimal places when written as text. */
  readonly precision: number
  /** @internal The whole day of the two-part Julian date. */
  readonly jd1: number
  /** @internal The fraction, within half a day. */
  readonly jd2: number
  readonly #deltaTdbTt: number | null

  /** @internal Use time(). */
  constructor(scale: TimeScale, jd1: number, jd2: number, format: TimeFormat, precision: number, deltaTdbTt: number | null = null) {
    if (!Number.isFinite(jd1) || !Number.isFinite(jd2)) throw new RangeError('A time must be finite')
    if (!Number.isInteger(precision) || precision < 0 || precision > 9) {
      throw new RangeError(`A time's precision is a whole number from 0 to 9, not ${precision}`)
    }
    this.scale = scale
    this.jd1 = jd1
    this.jd2 = jd2
    this.format = format
    this.precision = precision
    this.#deltaTdbTt = deltaTdbTt
  }

  /** The same instant in another scale. */
  to(scale: TimeScale): Time {
    if (!SCALES.includes(scale)) throw new TypeError(`Unknown time scale "${scale}"`)
    const { jd, deltaTdbTt } = convert(this.scale, scale, this.jd1, this.jd2, this.#deltaTdbTt)
    return new Time(scale, jd[0], jd[1], this.format, this.precision, deltaTdbTt)
  }

  get utc(): Time { return this.to('utc') }
  get tai(): Time { return this.to('tai') }
  get tt(): Time { return this.to('tt') }
  get tdb(): Time { return this.to('tdb') }
  get tcg(): Time { return this.to('tcg') }
  get tcb(): Time { return this.to('tcb') }

  /** The same instant written in another format, or at another precision. */
  inFormat(format: TimeFormat, precision = this.precision): Time {
    return new Time(this.scale, this.jd1, this.jd2, format, precision, this.#deltaTdbTt)
  }

  /** The Julian date, as one number (precise to about 40 microseconds near the present). */
  get jd(): number {
    return this.jd1 + this.jd2
  }

  /** The modified Julian date (JD − 2400000.5). */
  get mjd(): number {
    return (this.jd1 - DJM0) + this.jd2
  }

  /** The Julian year, such as 2000.0 for J2000.0. */
  get jyear(): number {
    return epj(this.jd1, this.jd2)
  }

  /** The Besselian year, such as 1950.0 for B1950.0. */
  get byear(): number {
    return epb(this.jd1, this.jd2)
  }

  /** Seconds since 1970-01-01 00:00:00 UTC, every UTC day 86 400 s (leap seconds aren't counted), as Astropy's unix. */
  get unix(): number {
    const utc = this.scale === 'utc' ? this : this.to('utc')
    const [e1, e2] = unixEpochJd()
    return (utc.jd1 - e1) * 86400 + (utc.jd2 - e2) * 86400
  }

  /** ISO text with a space: "2000-01-01 12:00:00.000", to `precision` places. */
  get iso(): string {
    return this.isoText(' ')
  }

  /** ISO text with a T: "2000-01-01T12:00:00.000". */
  get isot(): string {
    return this.isoText('T')
  }

  /** The Julian year as text: "J2000.000". */
  get jyearStr(): string {
    return `J${pythonFixed(this.jyear, this.precision)}`
  }

  /** The Besselian year as text: "B1950.000". */
  get byearStr(): string {
    return `B${pythonFixed(this.byear, this.precision)}`
  }

  /** The value in the time's own format. */
  get value(): number | string {
    switch (this.format) {
      case 'jd': return this.jd
      case 'mjd': return this.mjd
      case 'jyear': return this.jyear
      case 'byear': return this.byear
      case 'unix': return this.unix
      case 'iso': return this.iso
      case 'isot': return this.isot
      case 'jyear_str': return this.jyearStr
      case 'byear_str': return this.byearStr
    }
  }

  /** The time later by a duration: `t.plus(q(1, 'd'))`. On a UTC time this counts in TAI, so leap seconds count. */
  plus(duration: Quantity<'time'>): Time {
    const [d1, d2] = durationDays(duration)
    const working: TimeScale = this.scale === 'utc' ? 'tai' : this.scale
    const start = convert(this.scale, working, this.jd1, this.jd2, this.#deltaTdbTt)
    const [s1, s2] = dayFrac(start.jd[0] + d1, start.jd[1] + d2)
    const back = convert(working, this.scale, s1, s2, null)
    return new Time(this.scale, back.jd[0], back.jd[1], this.format, this.precision)
  }

  /**
   * The time earlier by a duration, or the interval from another time to this one, in seconds:
   * `t2.minus(t1)`. Between UTC times it counts in TAI; another time is converted to this one's
   * scale first.
   */
  minus(duration: Quantity<'time'>): Time
  minus(other: Time): Quantity<'time'>
  minus(other: Quantity<'time'> | Time): Time | Quantity<'time'> {
    if (!(other instanceof Time)) return this.plus(other.negate())
    const working: TimeScale = this.scale === 'utc' ? 'tai' : this.scale
    const a = convert(this.scale, working, this.jd1, this.jd2, this.#deltaTdbTt).jd
    const b = convert(other.scale, working, other.jd1, other.jd2, other.#deltaTdbTt).jd
    const [j1, j2] = dayFrac(a[0] - b[0], a[1] - b[1])
    // Astropy's TimeDelta in seconds: each part times 86400 (exact), then the sum.
    return new Quantity(j1 * 86400 + j2 * 86400, SECOND)
  }

  /** -1, 0 or 1 as this time is before, at or after the other. */
  compare(other: Time): number {
    return Math.sign(this.minus(other).value)
  }

  /** A JavaScript Date at this instant, to the millisecond, from its Unix time. */
  toDate(): Date {
    return new Date(Math.round(this.unix * 1000))
  }

  toString(): string {
    return String(this.value)
  }

  toJSON(): { value: number | string; format: TimeFormat; scale: TimeScale } {
    return { value: this.value, format: this.format, scale: this.scale }
  }

  /** Astropy's TimeString value, through ERFA's d2dtf. */
  private isoText(sep: ' ' | 'T'): string {
    const [iy, im, id, ihmsf, status] = d2dtf(this.scale.toUpperCase(), this.precision, this.jd1, this.jd2)
    if (status < 0) throw new RangeError(`ERFA can't write ${this.jd1 + this.jd2} as a date (status ${status})`)
    const two = (n: number) => String(n).padStart(2, '0')
    let text = `${iy}-${two(im)}-${two(id)}${sep}${two(ihmsf[0])}:${two(ihmsf[1])}:${two(ihmsf[2])}`
    if (this.precision > 0) text += `.${String(ihmsf[3]).padStart(this.precision, '0')}`
    return text
  }
}

const SECOND = parseUnit('s') as Unit<'time'>
const DAY = parseUnit('d') as Unit<'time'>

/** Astropy's quantity_day_frac: a duration as two parts of a day, exact for the usual units. */
function durationDays(duration: Quantity<'time'>): [number, number] {
  if (duration.kind !== 'time') throw new UnitConversionError(`${duration} isn't a duration`)
  if (duration.uncertainty !== null || duration.limit !== null) {
    throw new UncertaintyError(`${duration} has an uncertainty or is a limit, which a time can't carry`)
  }
  const factor = duration.unit.to(DAY)
  if (factor === 1) return dayFrac(duration.value, 0)
  if (factor > 1) return dayFrac(duration.value, 0, { factor })
  return dayFrac(duration.value, 0, { divisor: DAY.to(duration.unit) })
}

/**
 * A time: from ISO text (`'2000-01-01T12:00:00'`, UTC by default), a Julian or Besselian year
 * as text (`'J2000'`, TT), a number in a given format (`time(2451545, { format: 'jd' })`), a
 * two-part Julian date (`time([2451545, 0.25], { format: 'jd' })`), or a JavaScript Date.
 */
export function time(input: TimeInput, options: TimeOptions = {}): Time {
  const precision = options.precision ?? 3
  if (input instanceof Date) {
    return fromNumbers(input.getTime() / 1000, 0, 'unix', options.scale ?? 'utc', precision).inFormat('isot')
  }
  if (typeof input === 'string') {
    // Not trimmed: Astropy refuses a leading space in ISO text.
    const text = input
    if (EPOCH.test(text)) {
      const { jd, format } = readEpoch(text)
      if (options.format && options.format !== format) throw new TimeParseError(`"${text}" isn't in the ${options.format} format`)
      return new Time(options.scale ?? 'tt', jd[0], jd[1], format, precision)
    }
    const scale = options.scale ?? 'utc'
    const { jd, format, separator } = readIso(text, scale)
    // A date alone reads as either; with a time, ISO has a space and ISOT a T, as in Astropy.
    const wanted = options.format ?? format
    if ((wanted !== 'iso' && wanted !== 'isot') || (separator && wanted !== format)) {
      throw new TimeParseError(`"${text}" isn't in the ${wanted} format`)
    }
    return new Time(scale, jd[0], jd[1], wanted, precision)
  }
  const format = options.format
  if (!format || format === 'iso' || format === 'isot' || format === 'jyear_str' || format === 'byear_str') {
    throw new TypeError('A number needs its format: "jd", "mjd", "jyear", "byear" or "unix"')
  }
  const [val1, val2] = typeof input === 'number' ? [input, 0] : input
  return fromNumbers(val1, val2, format, options.scale ?? DEFAULT_SCALE[format], precision)
}

/** Astropy's set_jds for the numeric formats. */
function fromNumbers(val1: number, val2: number, format: TimeFormat, scale: TimeScale, precision: number): Time {
  if (!Number.isFinite(val1) || !Number.isFinite(val2)) throw new RangeError('A time must be finite')
  let jd: [number, number]
  switch (format) {
    case 'jd':
      jd = dayFrac(val1, val2)
      break
    case 'mjd': {
      const [a, b] = dayFrac(val1, val2)
      jd = dayFrac(a + DJM0, b)
      break
    }
    case 'jyear':
      jd = dayFrac(...epj2jd(val1 + val2))
      break
    case 'byear':
      jd = dayFrac(...epb2jd(val1 + val2))
      break
    case 'unix': {
      const [day, frac] = dayFrac(val1, val2, { divisor: 86400 })
      const [e1, e2] = unixEpochJd()
      let jd1 = e1 + day
      let jd2 = e2 + frac
      if (scale === 'utc') {
        const extra = roundHalfEven(jd2)
        jd1 += extra
        jd2 -= extra
        jd = [jd1, jd2]
      } else {
        jd = convert('utc', scale, jd1, jd2, null).jd
      }
      break
    }
    default:
      throw new TypeError(`A number can't be in the ${format} format`)
  }
  return new Time(scale, jd[0], jd[1], format, precision)
}
