// Angles as text: reading "12h30m45.6s", "-12d30m45s" or "12:30:45.6", and writing them back
// in sexagesimal or decimal form. Both follow Astropy's Angle: the same grammar, the same
// range checks, and to_string's rounding, carrying and padding, so a string written here is
// the one Astropy writes. The tests compare both with Astropy.
import { QuantityParseError, UnitConversionError } from './errors.ts'
import { parseUnit } from './parse-unit.ts'
import { Quantity } from './quantity.ts'
import type { Unit } from './units.ts'

// --- Reading ----------------------------------------------------------------------------

/**
 * Token types, one letter each, so the grammar can be matched as a regular expression over
 * the sequence: I a whole number, F a decimal (with a point), + a sign, H D M S hour, degree,
 * minute and second marks, C a colon, U another angle unit, E east or west, N north or south.
 */
interface Token {
  readonly type: 'I' | 'F' | '+' | 'H' | 'D' | 'M' | 'S' | 'C' | 'U' | 'E' | 'N'
  readonly value?: number
  readonly unit?: string
}

/**
 * Angle units read after a number, other than degrees and hours. Astropy tries its unit names
 * in alphabetical order and takes the first that matches, so "radian" reads as "rad" followed
 * by "ian", and fails: the long names are left out here for the same result.
 */
const SIMPLE_UNITS: Record<string, string> = {
  arcmin: 'arcmin', arcsec: 'arcsec', mas: 'mas', mrad: 'mrad', rad: 'rad', uas: 'uas', urad: 'urad',
}
const SIMPLE_UNIT = new RegExp(`^(?:${Object.keys(SIMPLE_UNITS).join('|')})`)

// Astropy's lexer, rule for rule and in its order. Only a space is ignored.
const LEXER: readonly [RegExp, (text: string, rest: string) => Token | null][] = [
  [/^(?:\d+\.\d*|\.\d+)(?:[eE][+\-−]?\d+)?/, (t) => ({ type: 'F', value: Number(t.replace('−', '-')) })],
  [/^\d+/, (t) => ({ type: 'I', value: Number(t) })],
  [/^[+\-−]/, (t) => ({ type: '+', value: t === '+' ? 1 : -1 })],
  [/^[EW]/, (t, rest) => (rest.length === 0 ? { type: 'E', value: t === 'W' ? -1 : 1 } : null)],
  [/^[NS]/, (t, rest) => (rest.length === 0 ? { type: 'N', value: t === 'S' ? -1 : 1 } : null)],
  [SIMPLE_UNIT, (t) => ({ type: 'U', unit: SIMPLE_UNITS[t] })],
  [/^(?:m(?:in(?:ute(?:s)?)?)?|′|'|ᵐ)/, () => ({ type: 'M' })],
  [/^(?:s(?:ec(?:ond(?:s)?)?)?|″|"|ˢ)/, () => ({ type: 'S' })],
  [/^(?:d(?:eg(?:ree(?:s)?)?)?|°)/, () => ({ type: 'D' })],
  [/^(?:hour(?:s)?|h(?:r)?|ʰ)/, () => ({ type: 'H' })],
  [/^:/, () => ({ type: 'C' })],
]

function lex(text: string): Token[] {
  const tokens: Token[] = []
  let rest = text.trim()
  outer: while (rest.length) {
    if (rest[0] === ' ') {
      rest = rest.slice(1)
      continue
    }
    for (const [pattern, make] of LEXER) {
      const match = pattern.exec(rest)?.[0]
      if (match === undefined) continue
      const token = make(match, rest.slice(match.length))
      if (!token) continue
      tokens.push(token)
      rest = rest.slice(match.length)
      continue outer
    }
    throw new QuantityParseError(`Unexpected "${rest[0]}" in the angle "${text}"`)
  }
  return tokens
}

// Astropy's grammar, over the token letters. A number is I or F; "generic" is one to three
// numbers separated by spaces or colons.
const NUM = '[IF]'
const GENERIC = `(?:${NUM}|I${NUM}|IC${NUM}|II${NUM}|ICIC${NUM})`
const SEXAGESIMAL = (mark: 'H' | 'D') =>
  `(?:I${mark}|I${mark}${NUM}|I${mark}IM|I${mark}FM|I${mark}IM${NUM}|I${mark}IM${NUM}S|${GENERIC}${mark})`
const GRAMMAR = new RegExp(`^\\+?(?:${SEXAGESIMAL('H')}E?|${SEXAGESIMAL('D')}[EN]?|${GENERIC}[MSU]?[EN]?)$`)

/** A unit that may be given as a hint or a target: "deg", "hourangle", or another angle unit. */
export type AngleUnit = 'deg' | 'hourangle' | 'arcmin' | 'arcsec' | 'mas' | 'uas' | 'rad' | (string & {})

function angleUnit(text: AngleUnit): Unit<'angle'> {
  const u = parseUnit(text)
  if (u.kind !== 'angle') throw new UnitConversionError(`${text} isn't an angle unit`)
  return u as Unit<'angle'>
}

/**
 * An angle from text, as Astropy's Angle reads it:
 *
 * - "12h30m45.6s", "12h30m", "12.5h", "12ʰ30ᵐ45ˢ" (hours);
 * - "-12d30m45s", "+41d12m00s", "10d30.5m", "1.5 deg", "12°30′45″" (degrees);
 * - "30m" and "45s" alone are arcminutes and arcseconds; "1.2 mas", "0.5 rad" and the like;
 * - "12:30:45.6" or "12 30 45.6", which need `unit` to say whether they are hours or degrees;
 * - a trailing W or S negates.
 *
 * The sign applies to the whole angle ("-0:30:00" is half a degree below zero). Minutes and
 * seconds must be under 60 (60 itself is allowed, as in Astropy), and hours within 24. The
 * angle is in the unit the text names, else in `unit`.
 */
export function parseAngle(text: string, unit?: AngleUnit): Quantity<'angle'> {
  const tokens = lex(text)
  const types = tokens.map((t) => t.type).join('')
  if (!GRAMMAR.test(types)) throw new QuantityParseError(`"${text}" isn't an angle Astropy would read`)

  let sign = 1
  const numbers: number[] = []
  let found: string | null = null
  for (const token of tokens) {
    if (token.type === '+' || token.type === 'E' || token.type === 'N') sign *= token.value ?? 1
    else if (token.type === 'I' || token.type === 'F') numbers.push(token.value ?? 0)
    else if (token.type === 'H') found = 'hourangle'
    else if (token.type === 'D') found = 'deg'
    else if (token.type === 'U') found ??= token.unit ?? null
  }
  if (found === null) {
    if (types.includes('M')) found = 'arcmin'
    else if (types.includes('S')) found = 'arcsec'
  }
  const angleUnitText = found ?? unit
  if (angleUnitText === undefined) {
    throw new QuantityParseError(`"${text}" names no unit: give one, such as parseAngle(text, "hourangle")`)
  }

  let value: number
  const [first = 0, minutes, seconds] = numbers
  if (minutes === undefined) {
    value = sign * first
  } else {
    // As Astropy: the first field carries the sign, so "-0d30m" is negative.
    const signed = sign * first
    if (angleUnitText === 'hourangle' && !(Math.abs(signed) <= 24)) throw rangeError('hours', signed, text)
    if (!(minutes >= 0 && minutes <= 60)) throw rangeError('minutes', minutes, text)
    let a = Math.abs(signed) + minutes / 60.0
    if (seconds !== undefined) {
      if (!(seconds >= 0 && seconds <= 60)) throw rangeError('seconds', seconds, text)
      a += seconds / 3600.0
    }
    value = Object.is(signed, -0) || signed < 0 ? -a : a
  }
  return new Quantity(value, angleUnit(angleUnitText))
}

function rangeError(field: string, value: number, text: string): QuantityParseError {
  return new QuantityParseError(`${value} ${field} is out of range in the angle "${text}"`)
}

// --- Writing ----------------------------------------------------------------------------

export interface FormatAngleOptions {
  /** The unit to write in: "deg" or "hourangle" give sexagesimal. Default: from `sep`, else the angle's own. */
  readonly unit?: AngleUnit
  /** A decimal number rather than sexagesimal. */
  readonly decimal?: boolean
  /**
   * The separators: "dms" or "hms" (one per field), ":" or " " (between fields), or
   * "fromunit", the default: dms for degrees, hms for hours. As in Astropy, a list gives
   * separators longer than a character: `["h ", "m ", "s"]` writes "14h 29m 42.95s".
   */
  readonly sep?: string | readonly string[]
  /** Decimal places of the last field (or of the number, with `decimal`). Default: as needed, up to 8. */
  readonly precision?: number
  /** A "+" on positive angles too. */
  readonly alwaysSign?: boolean
  /** Leading zeros on the first field: "05d" rather than "5d". */
  readonly pad?: boolean
  /** How many fields to write: 1 (degrees), 2 (and minutes) or 3 (and seconds, the default). */
  readonly fields?: 1 | 2 | 3
}

/**
 * An angle as text, as Astropy's Angle.to_string writes it: `formatAngle(q(187.69, "deg"),
 * { unit: "hourangle" })` is "12h30m45.6s". Rounding that reaches 60 carries into the next
 * field, and seconds always have two digits before the point.
 */
export function formatAngle(angle: Quantity<'angle'>, options: FormatAngleOptions = {}): string {
  const { decimal = false, sep = 'fromunit', precision, alwaysSign = false, pad = false, fields = 3 } = options
  if (decimal && sep !== 'fromunit') throw new TypeError('A decimal angle has no separator')
  const unitText = options.unit ?? (sep === 'dms' ? 'deg' : sep === 'hms' ? 'hourangle' : angle.unit.toString())
  const unit = angleUnit(unitText)
  const value = angle.to(unit).value
  const isDegrees = unit.equals(angleUnit('deg'))
  const sexagesimal = !decimal && (isDegrees || unit.equals(angleUnit('hourangle')))
  let text: string
  if (sexagesimal) {
    const marks = sep === 'fromunit' ? (isDegrees ? 'dms' : 'hms') : sep
    text = sexagesimalString(value, precision, pad, [...marks], fields)
  } else {
    text = precision === undefined ? pythonG(value) : pythonFixed(value, precision)
    const unitString = unit.toString()
    if (!decimal && unitString.length > 1) text += ` ${unitString}`
    else if (!decimal) text += unitString
  }
  if (alwaysSign && !text.startsWith('-')) text = `+${text}`
  return text
}

/** Astropy's _decimal_to_sexagesimal: truncated whole fields, the sign on each, -0 kept. */
function sexagesimal(a: number): [number, number, number] {
  const sign = Object.is(a, -0) || a < 0 ? -1 : 1
  const abs = Math.abs(a)
  const d = Math.trunc(abs)
  const df = abs - d
  const m = Math.trunc(df * 60.0)
  const mf = df * 60.0 - m
  const s = mf * 60.0
  return [Math.floor(sign * d), sign * Math.floor(m), sign * s]
}

/** Astropy's _decimal_to_sexagesimal_string, step for step. */
function sexagesimalString(
  angle: number, precision: number | undefined, pad: boolean, sepChars: string[], fields: 1 | 2 | 3,
): string {
  const parts = sexagesimal(angle)
  const negative = Object.is(parts[0], -0) || parts[0] < 0
  const values = parts.map((v) => Math.abs(v)) as [number, number, number]
  let sep: [string, string, string]
  if (sepChars.length === 0) sep = ['', '', '']
  else if (sepChars.length === 1) {
    const c = sepChars[0] ?? ''
    sep = fields === 3 ? [c, c, ''] : fields === 2 ? [c, '', ''] : ['', '', '']
  } else if (sepChars.length === 2) sep = [sepChars[0] ?? '', sepChars[1] ?? '', '']
  else if (sepChars.length === 3) sep = [sepChars[0] ?? '', sepChars[1] ?? '', sepChars[2] ?? '']
  else throw new TypeError('Give one, two or three separators')

  // Rounding that reaches 60 carries upward; a hidden field rounds at its middle.
  const ndp = precision ?? 8
  if (fields === 3) {
    if (Number(pythonFixed(values[2], ndp)) >= 60.0) {
      values[2] = 0.0
      values[1] += 1.0
    }
  } else if (fields === 2) {
    if (values[2] >= 30.0) values[1] += 1.0
  } else if (values[1] + values[2] / 60.0 >= 30.0) {
    values[0] += 1.0
  }
  if (fields >= 2 && values[1] >= 60.0) {
    values[1] = 0.0
    values[0] += 1.0
  }

  const whole = values[0].toFixed(0)
  let literal = `${negative ? '-' : ''}${pad ? whole.padStart(2, '0') : whole}${sep[0]}`
  if (fields >= 2) literal += `${String(Math.trunc(values[1])).padStart(2, '0')}${sep[1]}`
  if (fields === 3) {
    let last = precision === undefined
      ? pythonFixed(values[2], 8).replace(/0+$/, '').replace(/\.$/, '')
      : pythonFixed(values[2], precision)
    if (last.length === 1 || last[1] === '.') last = `0${last}`
    literal += `${last}${sep[2]}`
  }
  return literal
}

/**
 * Python's "{:.pf}": x to p decimal places, an exact tie rounded to even (JavaScript's
 * toFixed rounds it up), and -0 written "-0".
 */
export function pythonFixed(x: number, p: number): string {
  let text = x.toFixed(p)
  // A tie has at most p + 1 decimals, so p + 30 places write it exactly.
  const exact = x.toFixed(Math.min(100, p + 30))
  const point = exact.indexOf('.')
  const beyond = exact.slice(point + 1 + p)
  if (/^50*$/.test(beyond)) {
    const kept = p === 0 ? exact.slice(0, point) : exact.slice(0, point + 1 + p)
    const lastDigit = Number(kept.at(-1))
    if (lastDigit % 2 === 0) text = kept
  }
  if ((Object.is(x, -0) || (x < 0 && !text.startsWith('-')))) text = `-${text}`
  return text
}

/** Python's "{:g}": six significant digits, trailing zeros dropped, an exponent outside 1e-4 to 1e6. */
export function pythonG(x: number): string {
  if (x === 0) return Object.is(x, -0) ? '-0' : '0'
  const exponent = Number(x.toExponential(5).split('e')[1])
  if (exponent >= -4 && exponent < 6) {
    const text = pythonFixed(x, 5 - exponent)
    return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text
  }
  const [mantissa = '', exp = ''] = x.toExponential(5).split('e')
  const trimmed = mantissa.includes('.') ? mantissa.replace(/0+$/, '').replace(/\.$/, '') : mantissa
  const digits = exp.replace(/^[+-]/, '').padStart(2, '0')
  return `${trimmed}e${exp.startsWith('-') ? '-' : '+'}${digits}`
}
