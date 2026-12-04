// Units: what each symbol means, how units combine, and the factor between two of them.
//
// A unit is a product of base units, as in Astropy: the seven SI base units and the radian,
// since an angle is a dimension of its own (a rad doesn't convert to a plain number). Each unit
// has a dimension (the base units' exponents) and a size, and two units convert only when
// their dimensions match.
//
// Logarithmic units (mag, dex, log10(X)) are not sizes of anything. They live here as a unit
// with a `log` part, and Quantity converts them; Unit.to refuses them.
import {
  ASTRONOMICAL_UNIT, GRAVITATIONAL_CONSTANT, JULIAN_YEAR, LIGHT_YEAR, NOMINAL_EARTH_GM, NOMINAL_EARTH_RADIUS,
  NOMINAL_JUPITER_GM, NOMINAL_JUPITER_RADIUS, NOMINAL_SOLAR_GM, NOMINAL_SOLAR_IRRADIANCE, NOMINAL_SOLAR_LUMINOSITY,
  NOMINAL_SOLAR_RADIUS,
} from './constants.ts'
import { UnitConversionError } from './errors.ts'

// --- Dimensions -------------------------------------------------------------------------

/** The base units, in the order a dimension lists their exponents. */
export const BASE_UNITS = ['m', 'kg', 's', 'A', 'K', 'mol', 'cd', 'rad'] as const
type Base = (typeof BASE_UNITS)[number]

/** Exponents of the base units, in BASE_UNITS' order. */
type Dims = readonly number[]

function dims(spec: Partial<Record<Base, number>>): Dims {
  return BASE_UNITS.map((base) => spec[base] ?? 0)
}

const dimsKey = (d: Dims) => d.join(',')
const sameDims = (a: Dims, b: Dims) => a.every((x, i) => x === b[i])

/**
 * Each kind of quantity this library names, by its dimension. The names are Astropy's
 * physical types (its first name where it has several, such as "speed" for speed/velocity).
 */
const KIND_DIMS = {
  dimensionless: {},
  length: { m: 1 },
  mass: { kg: 1 },
  time: { s: 1 },
  'electrical current': { A: 1 },
  temperature: { K: 1 },
  'amount of substance': { mol: 1 },
  'luminous intensity': { cd: 1 },
  angle: { rad: 1 },
  'solid angle': { rad: 2 },
  area: { m: 2 },
  volume: { m: 3 },
  speed: { m: 1, s: -1 },
  acceleration: { m: 1, s: -2 },
  frequency: { s: -1 },
  'angular speed': { rad: 1, s: -1 },
  momentum: { kg: 1, m: 1, s: -1 },
  force: { kg: 1, m: 1, s: -2 },
  energy: { kg: 1, m: 2, s: -2 },
  power: { kg: 1, m: 2, s: -3 },
  'energy flux': { kg: 1, s: -3 },
  'spectral flux density': { kg: 1, s: -2 },
  pressure: { kg: 1, m: -1, s: -2 },
  'mass density': { kg: 1, m: -3 },
} as const satisfies Record<string, Partial<Record<Base, number>>>

/** A kind of quantity with a linear unit, such as "length" or "angular speed". */
export type LinearKind = keyof typeof KIND_DIMS

/**
 * A kind this library names. Logarithmic units have kinds of their own: "magnitude", "dex"
 * (a dimensionless dex, such as a metallicity), and "log(K)" for log10 of a unit of kind K.
 */
export type KnownKind = LinearKind | 'magnitude' | 'dex' | `log(${LinearKind})`

/** Any kind. One with no name is written as its dimension in base units, such as "m^3 kg^-1 s^-2". */
export type Kind = KnownKind | (string & {})

const KIND_BY_DIMS = new Map<string, LinearKind>(
  Object.entries(KIND_DIMS).map(([kind, spec]) => [dimsKey(dims(spec)), kind as LinearKind]),
)

function kindOfDims(d: Dims): string {
  const known = KIND_BY_DIMS.get(dimsKey(d))
  if (known) return known
  return BASE_UNITS.flatMap((base, i) => {
    const power = d[i] ?? 0
    return power === 0 ? [] : [power === 1 ? base : `${base}^${power}`]
  }).join(' ')
}

// --- Sizes ------------------------------------------------------------------------------

/**
 * A unit's size in base units: num / den × pi^pi × G^g. Pi and G are kept apart so they
 * cancel exactly: arcsec to deg is then exactly 180/648000, and a mass ratio is a ratio of GMs,
 * free of G's uncertainty. num and den are exact wherever the definitions allow.
 */
interface Scale {
  readonly num: number
  readonly den: number
  readonly pi: number
  readonly g: number
}

const size = (num: number, den = 1, pi = 0, g = 0): Scale => ({ num, den, pi, g })

const ONE = size(1)

/**
 * A power snapped to the nearest fraction with a denominator up to 10, as Astropy does, so
 * float error doesn't build up: 0.1 × 3 is 0.3, and 1/6 six times is 1.
 */
export function snapPower(p: number): number {
  for (let den = 1; den <= 10; den++) {
    const num = Math.round(p * den)
    if (Math.abs(p - num / den) <= 8 * Number.EPSILON * Math.max(1, Math.abs(p))) return num / den + 0
  }
  return p
}

/** Throws when a size has overflowed or underflowed, rather than carrying Infinity or 0 along. */
function checkScale(s: Scale): Scale {
  for (const x of [s.num, s.den]) {
    if (!Number.isFinite(x) || x === 0) throw new RangeError('A unit this large or small is out of range')
  }
  return s
}

function timesScale(a: Scale, b: Scale): Scale {
  return checkScale({ num: a.num * b.num, den: a.den * b.den, pi: snapPower(a.pi + b.pi), g: snapPower(a.g + b.g) })
}

function powScale(a: Scale, n: number): Scale {
  const pi = snapPower(a.pi * n)
  const g = snapPower(a.g * n)
  return checkScale(n >= 0
    ? { num: a.num ** n, den: a.den ** n, pi, g }
    : { num: a.den ** -n, den: a.num ** -n, pi, g })
}

/** Multiplies by x^n, dividing for n = -1 so the result is correctly rounded. */
function timesPower(value: number, x: number, n: number): number {
  if (n === 0) return value
  if (n === 1) return value * x
  if (n === -1) return value / x
  return value * x ** n
}

/** A size in base units as one number: num pi^pi G^g / den, so a parsec is (au × 648000)/pi. */
function sizeInBase(s: Scale): number {
  return timesPower(timesPower(s.num, Math.PI, s.pi), GRAVITATIONAL_CONSTANT.value, s.g) / s.den
}

/**
 * The factor from a to b. Where pi and G cancel, it is one division of exact products, so
 * arcsec to deg is exactly 1/3600. Where they don't, it is the ratio of the two sizes, as
 * Astropy computes it: light years to parsecs agrees with Astropy to the last digit.
 */
function ratio(a: Scale, b: Scale): number {
  let factor = a.pi === b.pi && a.g === b.g ? (a.num * b.den) / (a.den * b.num) : sizeInBase(a) / sizeInBase(b)
  // The products can overflow where the factor itself wouldn't: divide pairwise instead.
  if (!Number.isFinite(factor) || factor === 0) {
    factor = (a.num / b.num) * (b.den / a.den)
    factor = timesPower(factor, Math.PI, a.pi - b.pi)
    factor = timesPower(factor, GRAVITATIONAL_CONSTANT.value, a.g - b.g)
  }
  if (!Number.isFinite(factor) || factor === 0) throw new RangeError('The factor between these units is out of range')
  return factor
}

// --- Definitions ------------------------------------------------------------------------

interface Definition {
  readonly kind: LinearKind
  readonly size: Scale
  readonly aliases?: readonly string[]
  /** Whether SI prefixes apply, as in km, Myr or mas... (mas and uas are defined on their own). */
  readonly prefixes?: boolean
}

/**
 * Every unit symbol this library reads, with Astropy's spellings as aliases. The kind is
 * repeated here for the type system, which reads it to type a quantity from its unit; a test
 * checks it matches the dimension.
 */
export const DEFINITIONS = {
  // Length
  m: { kind: 'length', size: ONE, prefixes: true },
  au: { kind: 'length', size: size(ASTRONOMICAL_UNIT), aliases: ['AU'] },
  pc: { kind: 'length', size: size(ASTRONOMICAL_UNIT * 648_000, 1, -1), prefixes: true, aliases: ['parsec'] },
  lyr: { kind: 'length', size: size(LIGHT_YEAR), aliases: ['ly', 'lightyear'] },
  Angstrom: { kind: 'length', size: size(1, 1e10), aliases: ['AA', 'angstrom'] },
  R_sun: { kind: 'length', size: size(NOMINAL_SOLAR_RADIUS), aliases: ['solRad'] },
  R_earth: { kind: 'length', size: size(NOMINAL_EARTH_RADIUS), aliases: ['earthRad'] },
  R_jup: { kind: 'length', size: size(NOMINAL_JUPITER_RADIUS), aliases: ['jupiterRad'] },
  // Mass. The Sun's, Earth's and Jupiter's are their nominal GM divided by G.
  g: { kind: 'mass', size: size(1, 1000), prefixes: true },
  M_sun: { kind: 'mass', size: size(NOMINAL_SOLAR_GM, 1, 0, -1), aliases: ['solMass'] },
  M_earth: { kind: 'mass', size: size(NOMINAL_EARTH_GM, 1, 0, -1), aliases: ['earthMass'] },
  M_jup: { kind: 'mass', size: size(NOMINAL_JUPITER_GM, 1, 0, -1), aliases: ['jupiterMass'] },
  // Time. A year is a Julian year.
  s: { kind: 'time', size: ONE, prefixes: true },
  min: { kind: 'time', size: size(60) },
  h: { kind: 'time', size: size(3600) },
  d: { kind: 'time', size: size(86_400) },
  yr: { kind: 'time', size: size(JULIAN_YEAR), prefixes: true, aliases: ['year'] },
  // Temperature, current, amount, luminous intensity
  K: { kind: 'temperature', size: ONE, prefixes: true },
  A: { kind: 'electrical current', size: ONE },
  mol: { kind: 'amount of substance', size: ONE },
  cd: { kind: 'luminous intensity', size: ONE },
  // Angles
  rad: { kind: 'angle', size: ONE, prefixes: true },
  deg: { kind: 'angle', size: size(1, 180, 1), aliases: ['degree'] },
  arcmin: { kind: 'angle', size: size(1, 10_800, 1) },
  arcsec: { kind: 'angle', size: size(1, 648_000, 1) },
  mas: { kind: 'angle', size: size(1, 648_000_000, 1) },
  uas: { kind: 'angle', size: size(1, 648_000_000_000, 1) },
  hourangle: { kind: 'angle', size: size(1, 12, 1) },
  sr: { kind: 'solid angle', size: ONE },
  // Frequency, energy, power, flux
  Hz: { kind: 'frequency', size: ONE, prefixes: true },
  J: { kind: 'energy', size: ONE, prefixes: true },
  erg: { kind: 'energy', size: size(1, 1e7) },
  // The elementary charge is exact (SI 2019), so the electronvolt is too.
  eV: { kind: 'energy', size: size(1.602_176_634e-19), prefixes: true },
  W: { kind: 'power', size: ONE, prefixes: true },
  L_sun: { kind: 'power', size: size(NOMINAL_SOLAR_LUMINOSITY), aliases: ['solLum'] },
  Jy: { kind: 'spectral flux density', size: size(1, 1e26), prefixes: true },
  // Not an Astropy unit: the flux Earth receives from the Sun, as the NASA Exoplanet Archive
  // gives insolation. Taken as the nominal total solar irradiance at 1 au.
  S_earth: { kind: 'energy flux', size: size(NOMINAL_SOLAR_IRRADIANCE) },
} as const satisfies Record<string, Definition>

/** SI prefixes and their powers of ten. `u` is micro; µ and μ are read as u. */
export const PREFIXES = {
  Y: 24, Z: 21, E: 18, P: 15, T: 12, G: 9, M: 6, k: 3, h: 2, da: 1,
  d: -1, c: -2, m: -3, u: -6, n: -9, p: -12, f: -15, a: -18, z: -21, y: -24,
} as const

/** A symbol the parser knows: its canonical spelling, dimension and size. */
interface Entry {
  readonly key: string
  readonly dims: Dims
  readonly size: Scale
}

function prefixed(base: Scale, power: number): Scale {
  return power >= 0 ? { ...base, num: base.num * 10 ** power } : { ...base, den: base.den * 10 ** -power }
}

/** Every symbol, alias and prefixed symbol. Built once; a clash between two is a bug here. */
export const REGISTRY: ReadonlyMap<string, Entry> = (() => {
  const registry = new Map<string, Entry>()
  const add = (symbol: string, entry: Entry) => {
    if (registry.has(symbol)) throw new Error(`Unit symbol ${symbol} is defined twice`)
    registry.set(symbol, entry)
  }
  for (const [symbol, def] of Object.entries(DEFINITIONS) as [string, Definition][]) {
    const d = dims(KIND_DIMS[def.kind])
    add(symbol, { key: symbol, dims: d, size: def.size })
    for (const alias of def.aliases ?? []) add(alias, { key: symbol, dims: d, size: def.size })
    if (def.prefixes) {
      for (const [prefix, power] of Object.entries(PREFIXES)) {
        const name = prefix + symbol
        add(name, { key: name, dims: d, size: prefixed(def.size, power) })
      }
    }
  }
  return registry
})()

// --- Units ------------------------------------------------------------------------------

/** One symbol of a unit and its power, as written: `display` keeps the spelling given. */
interface Term {
  readonly key: string
  readonly display: string
  readonly power: number
}

/** The logarithmic part of mag, dex and log10(X): which logarithm, and of what unit. */
export interface LogPart {
  readonly type: 'mag' | 'dex'
  readonly physical: Unit
}

/**
 * A unit: a product of symbols with powers, such as km/s or log10(cm/s^2). Make one with
 * `unit("km/s")`. `K` is its kind, such as "speed", where the type system can tell.
 */
export class Unit<K extends string = Kind> {
  /** @internal The symbols and their powers, in the order written. */
  readonly terms: readonly Term[]
  /** @internal Exponents of the base units. */
  readonly dims: Dims
  /** @internal The size in base units. */
  readonly size: Scale
  /** @internal Set for mag, dex and log10(X). */
  readonly log: LogPart | null

  /** @internal Use `unit()`. */
  constructor(terms: readonly Term[], dims: Dims, size: Scale, log: LogPart | null = null) {
    this.terms = terms
    this.dims = dims
    this.size = size
    this.log = log
  }

  /** @internal A logarithmic unit: mag, dex, or log10 of `physical` ("dex(X)" in Astropy). */
  static logarithmic(type: 'mag' | 'dex', physical: Unit): Unit {
    return new Unit([], physical.dims, physical.size, { type, physical })
  }

  /** The kind of quantity, such as "length", "speed", "magnitude" or "log(power)". */
  get kind(): K {
    if (this.log) {
      if (this.log.type === 'mag') return 'magnitude' as K
      const physical = this.log.physical.kind
      return (physical === 'dimensionless' ? 'dex' : `log(${physical})`) as K
    }
    return kindOfDims(this.dims) as K
  }

  /** Whether this is mag, dex or log10(X). */
  get isLogarithmic(): boolean {
    return this.log !== null
  }

  /** This unit times another, such as `unit("km").times(unit("s"))` for km s. */
  times(other: Unit): Unit {
    this.requireLinear('multiplied')
    other.requireLinear('multiplied')
    return new Unit(mergeTerms(this.terms, other.terms, 1), this.dims.map((x, i) => snapPower(x + (other.dims[i] ?? 0))),
      timesScale(this.size, other.size))
  }

  /** This unit divided by another. */
  div(other: Unit): Unit {
    this.requireLinear('divided')
    other.requireLinear('divided')
    return new Unit(mergeTerms(this.terms, other.terms, -1), this.dims.map((x, i) => snapPower(x - (other.dims[i] ?? 0))),
      timesScale(this.size, powScale(other.size, -1)))
  }

  /** This unit to a power, which may be a fraction (`unit("m^2").pow(0.5)` is m). */
  pow(n: number): Unit {
    this.requireLinear('raised to a power')
    if (!Number.isFinite(n)) throw new RangeError(`A unit's power must be a finite number, not ${n}`)
    const terms = n === 0 ? [] : this.terms.map((t) => ({ ...t, power: snapPower(t.power * n) })).filter((t) => t.power !== 0)
    return new Unit(terms, this.dims.map((x) => snapPower(x * n)), powScale(this.size, n))
  }

  /**
   * The number a value in this unit is multiplied by to give it in `other`: `unit("km").to(unit("m"))`
   * is 1000. Throws a UnitConversionError for units of different kinds. Logarithmic units
   * don't convert by a factor: convert a quantity in them with Quantity.to.
   */
  to(other: Unit): number {
    if (this.log || other.log) {
      throw new UnitConversionError(
        `${this} to ${other} isn't a factor: convert a quantity with Quantity.to for magnitudes and dex`,
      )
    }
    if (!sameDims(this.dims, other.dims)) {
      const self = this.toString() || 'dimensionless'
      const target = other.toString() || 'dimensionless'
      throw new UnitConversionError(`${self} (${this.kind}) can't be converted to ${target} (${other.kind})`)
    }
    return ratio(this.size, other.size)
  }

  /**
   * Whether a quantity in this unit converts to `other`: the same kind, both logarithmic of one
   * kind, or log10 of a unit and the unit (mag and dex of a plain number).
   */
  isEquivalent(other: Unit): boolean {
    if (this.log || other.log) {
      return (this.log?.physical ?? this).isEquivalent(other.log?.physical ?? other)
    }
    return sameDims(this.dims, other.dims)
  }

  /** Whether the two units are the same size and kind, however written: km/s equals m/ms. */
  equals(other: Unit): boolean {
    if (this.log || other.log) {
      return !!this.log && !!other.log && this.log.type === other.log.type && this.log.physical.equals(other.log.physical)
    }
    return sameDims(this.dims, other.dims) && Math.abs(ratio(this.size, other.size) - 1) <= 4 * Number.EPSILON
  }

  /** The unit as written: "km/s", "erg/(cm^2 s)", "log10(cm/s^2)". Dimensionless is "". */
  toString(): string {
    if (this.log) {
      if (this.log.type === 'mag') return 'mag'
      const physical = this.log.physical.toString()
      return physical ? `log10(${physical})` : 'dex'
    }
    return formatTerms(this.terms)
  }

  toJSON(): string {
    return this.toString()
  }

  private requireLinear(verb: string): void {
    if (this.log) throw new UnitConversionError(`${this} is logarithmic and can't be ${verb}`)
  }
}

/** a's terms with b's added at `sign` times their power, keeping the order first written. */
function mergeTerms(a: readonly Term[], b: readonly Term[], sign: 1 | -1): Term[] {
  const terms = a.map((t) => ({ ...t }))
  for (const t of b) {
    const same = terms.find((x) => x.key === t.key)
    if (same) same.power = snapPower(same.power + sign * t.power)
    else terms.push({ ...t, power: sign * t.power })
  }
  return terms.filter((t) => t.power !== 0)
}

/** A power as written back: "2", "-1", or a fraction in parentheses, "(1/2)", which reads back exactly. */
function powerText(p: number): string {
  if (Number.isInteger(p)) return String(p)
  for (let den = 2; den <= 10; den++) {
    const num = Math.round(p * den)
    if (num / den === p) return `(${num}/${den})`
  }
  return String(p)
}

function formatTerms(terms: readonly Term[]): string {
  const term = (t: Term, power: number) => (power === 1 ? t.display : `${t.display}^${powerText(power)}`)
  const top = terms.filter((t) => t.power > 0).map((t) => term(t, t.power))
  const bottom = terms.filter((t) => t.power < 0).map((t) => term(t, -t.power))
  if (bottom.length === 0) return top.join(' ')
  const below = bottom.length === 1 ? bottom[0] : `(${bottom.join(' ')})`
  return `${top.length ? top.join(' ') : '1'}/${below}`
}

/** @internal The unit of one symbol, as written. */
export function symbolUnit(display: string, entry: Entry): Unit {
  return new Unit([{ key: entry.key, display, power: 1 }], entry.dims, entry.size)
}

/** The dimensionless unit, written "". */
export const DIMENSIONLESS: Unit<'dimensionless'> = new Unit([], dims({}), ONE)
