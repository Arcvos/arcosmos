// Quantities: a value, its unit, its uncertainty and whether it is a limit.
//
// Uncertainties take the forms the Arcosmos API publishes: a symmetric one-sigma error,
// asymmetric errors (plus >= 0, minus <= 0), or 16th and 84th percentiles. Missing (null)
// means none is known, and anything computed from it has none either; an exact value has
// sigma 0.
//
// - Converting units and scaling by a number are exact, and carry every form of uncertainty
//   and any limit along. A negative factor swaps plus and minus, and upper and lower.
// - Arithmetic between quantities propagates symmetric errors to first order, treating the
//   operands as independent: `a.minus(a)` has sigma times sqrt(2), not 0. Asymmetric errors,
//   percentiles and limits are refused there, since first-order propagation doesn't define
//   them: call `symmetrized()` first, saying how.
import { QuantityParseError, UncertaintyError, UnitConversionError } from './errors.ts'
import type { ConvertibleKind, KindOf, TargetKind, UnitTarget } from './kinds.ts'
import { parseUnit } from './parse-unit.ts'
import { DIMENSIONLESS, type Kind, type LogPart, Unit } from './units.ts'

/** A one-sigma error, in the value's unit. */
export interface SymmetricUncertainty {
  readonly kind: 'symmetric'
  readonly value: number
}

/** Upper and lower errors, in the value's unit: plus >= 0, minus <= 0. Either may be unknown. */
export interface AsymmetricUncertainty {
  readonly kind: 'asymmetric'
  readonly plus: number | null
  readonly minus: number | null
}

/** The 16th and 84th percentiles of a distribution whose median is the value, in its unit. */
export interface PercentileUncertainty {
  readonly kind: 'percentiles'
  readonly p16: number | null
  readonly p84: number | null
}

/** An uncertainty in the form its source publishes it. */
export type Uncertainty = SymmetricUncertainty | AsymmetricUncertainty | PercentileUncertainty

/** Set when a value is a limit rather than a measurement. */
export type Limit = 'upper' | 'lower'

export interface QuantityOptions {
  /** A one-sigma error, in the value's unit. 0 for an exact value. */
  readonly sigma?: number
  /** Any other form of uncertainty. Give this or sigma, not both. */
  readonly uncertainty?: Uncertainty | null
  readonly limit?: Limit | null
}

/** A quantity as JSON, in the shape of the API's measurements. Dimensionless is a null unit. */
export interface QuantityJSON {
  readonly value: number
  readonly unit: string | null
  readonly uncertainty: Uncertainty | null
  readonly limit?: Limit
}

/** How symmetrized() turns asymmetric errors into one: the larger side, or the mean of the two. */
export type SymmetrizeRule = 'larger' | 'mean'

const symmetric = (value: number): SymmetricUncertainty => ({ kind: 'symmetric', value })

/** Normalizes -0 to 0, which would otherwise print as "-0". */
const plain = (x: number) => x + 0

function checkUncertainty(u: Uncertainty | null): void {
  if (!u) return
  const bad = (message: string) => new RangeError(`Invalid uncertainty: ${message}`)
  if (u.kind === 'symmetric') {
    if (!(u.value >= 0) || !Number.isFinite(u.value)) throw bad(`sigma must be a finite number >= 0, not ${u.value}`)
  } else if (u.kind === 'asymmetric') {
    if (u.plus !== null && (!(u.plus >= 0) || !Number.isFinite(u.plus))) throw bad(`plus must be >= 0, not ${u.plus}`)
    if (u.minus !== null && (!(u.minus <= 0) || !Number.isFinite(u.minus))) throw bad(`minus must be <= 0, not ${u.minus}`)
  } else if (u.kind === 'percentiles') {
    for (const p of [u.p16, u.p84]) if (p !== null && !Number.isFinite(p)) throw bad(`a percentile must be finite, not ${p}`)
    if (u.p16 !== null && u.p84 !== null && u.p16 > u.p84) throw bad(`p16 (${u.p16}) is above p84 (${u.p84})`)
  } else {
    throw bad(`unknown kind "${(u as { kind: unknown }).kind}"`)
  }
}

/**
 * The quantity under a linear map: `map` for values, `scale` for differences (errors), and
 * `flip` when the map reverses order, swapping plus and minus, p16 and p84, upper and lower.
 */
function transform<K extends string>(
  q: Quantity<string>, unit: Unit<K>, map: (x: number) => number, scale: (dx: number) => number, flip: boolean,
): Quantity<K> {
  const u = q.uncertainty
  const side = (x: number | null) => (x === null ? null : plain(scale(x)))
  const point = (x: number | null) => (x === null ? null : map(x))
  let uncertainty: Uncertainty | null = null
  if (u?.kind === 'symmetric') uncertainty = symmetric(Math.abs(scale(u.value)))
  else if (u?.kind === 'asymmetric') {
    uncertainty = flip
      ? { kind: 'asymmetric', plus: side(u.minus), minus: side(u.plus) }
      : { kind: 'asymmetric', plus: side(u.plus), minus: side(u.minus) }
  } else if (u?.kind === 'percentiles') {
    uncertainty = flip
      ? { kind: 'percentiles', p16: point(u.p84), p84: point(u.p16) }
      : { kind: 'percentiles', p16: point(u.p16), p84: point(u.p84) }
  }
  const limit = q.limit && flip ? (q.limit === 'upper' ? 'lower' : 'upper') : q.limit
  return new Quantity(map(q.value), unit, uncertainty, limit)
}

/** The linear map from one logarithmic unit to another: x_to = a x + b. 1 mag is -0.4 dex. */
function logConversion(from: LogPart, to: LogPart): { a: number; b: number } {
  const factor = from.physical.to(to.physical)
  const toDex = from.type === 'mag' ? -0.4 : 1
  const fromDex = to.type === 'mag' ? -2.5 : 1
  const a = from.type === to.type ? 1 : toDex * fromDex
  return { a, b: fromDex * Math.log10(factor) }
}

/** The square root of the sum of squares, or null if any term is unknown. */
function quadrature(...terms: (number | null)[]): number | null {
  return terms.some((t) => t === null) ? null : Math.hypot(...(terms as number[]))
}

/**
 * A value with a unit, and its uncertainty if known. `K` is its kind, such as "length", where
 * the type system can tell. Make one with `q(10, "ly")`. Immutable: every operation returns a
 * new quantity.
 */
export class Quantity<K extends string = Kind> {
  readonly value: number
  readonly unit: Unit<K>
  /** Null when no uncertainty is known. */
  readonly uncertainty: Uncertainty | null
  /** Set when the value is an upper or lower limit rather than a measurement. */
  readonly limit: Limit | null

  constructor(value: number, unit: Unit<K>, uncertainty: Uncertainty | null = null, limit: Limit | null = null) {
    if (!Number.isFinite(value)) throw new RangeError(`A quantity's value must be a finite number, not ${value}`)
    checkUncertainty(uncertainty)
    if (limit !== null && limit !== 'upper' && limit !== 'lower') throw new RangeError(`Invalid limit "${limit}"`)
    this.value = value
    this.unit = unit
    this.uncertainty = uncertainty
    this.limit = limit
  }

  /** The kind of quantity, such as "length". */
  get kind(): K {
    return this.unit.kind
  }

  /** The one-sigma error when the uncertainty is symmetric; null otherwise. */
  get sigma(): number | null {
    return this.uncertainty?.kind === 'symmetric' ? this.uncertainty.value : null
  }

  // Methods that take a quantity or unit of the same kind read the kind from `this`, rather
  // than from K, so a Quantity<"length"> is still a Quantity<string> wherever any is accepted.

  /**
   * The quantity in another unit of the same kind: `q(10, "ly").to("pc")`. Exact, uncertainty
   * included. Magnitudes and dex convert to each other.
   */
  to<Q extends Quantity<string>, const T extends UnitTarget<KindOfQuantity<Q>>>(this: Q, target: T): Quantity<TargetKind<T>> {
    const unit: Unit = typeof target === 'string' ? parseUnit(target) : target
    let result: Quantity<string>
    if (this.unit.log || unit.log) {
      if (!this.unit.log || !unit.log) {
        throw new UnitConversionError(`Converting ${this.unit} to ${unit}, between a logarithmic and a linear unit, isn't built yet`)
      }
      const { a, b } = logConversion(this.unit.log, unit.log)
      result = transform(this, unit, (x) => a * x + b, (dx) => a * dx, a < 0)
    } else {
      const factor = this.unit.to(unit)
      result = transform(this, unit, (x) => x * factor, (dx) => dx * factor, false)
    }
    return result as Quantity<TargetKind<T>>
  }

  /** The value in another unit: `q(10, "ly").valueIn("pc")`. */
  valueIn<Q extends Quantity<string>>(this: Q, target: UnitTarget<KindOfQuantity<Q>>): number {
    return (this as Quantity<string>).to(target as string | Unit).value
  }

  /** The same quantity typed as kind K2, checked when it runs: `a.div(b).as("speed")`. */
  as<K2 extends Kind>(kind: K2): Quantity<K2> {
    if ((this.kind as string) !== kind) throw new UnitConversionError(`${this} is a quantity of ${this.kind}, not ${kind}`)
    return this as unknown as Quantity<K2>
  }

  /** The sum, in this quantity's unit. Sigmas add in quadrature. */
  plus<Q extends Quantity<string>>(this: Q, other: Quantity<ConvertibleKind<KindOfQuantity<Q>>>): Quantity<KindOfQuantity<Q>> {
    return add(this, other, 1) as Quantity<KindOfQuantity<Q>>
  }

  /** The difference, in this quantity's unit. Sigmas add in quadrature. */
  minus<Q extends Quantity<string>>(this: Q, other: Quantity<ConvertibleKind<KindOfQuantity<Q>>>): Quantity<KindOfQuantity<Q>> {
    return add(this, other, -1) as Quantity<KindOfQuantity<Q>>
  }

  /** Times a number, which is exact, or times a quantity, with first-order propagation. */
  times(factor: number): Quantity<K>
  times(other: Quantity<string>): Quantity
  times(other: number | Quantity<string>): Quantity<string> {
    if (typeof other === 'number') return this.scaled(other, (x) => x * other)
    requireArithmetic(this, 'multiplied')
    requireArithmetic(other, 'multiplied')
    const unit = this.unit.times(other.unit)
    const [a, b] = [this.value, other.value]
    const sa = this.sigma
    const sb = other.sigma
    const sigma = sa === null || sb === null ? null : Math.hypot(b * sa, a * sb)
    return new Quantity(a * b, unit, sigma === null ? null : symmetric(sigma))
  }

  /** Divided by a number, which is exact, or by a quantity, with first-order propagation. */
  div(divisor: number): Quantity<K>
  div(other: Quantity<string>): Quantity
  div(other: number | Quantity<string>): Quantity<string> {
    if (typeof other === 'number') {
      if (!Number.isFinite(other)) throw new RangeError(`A quantity can only be divided by a finite number, not ${other}`)
      if (other === 0) throw new RangeError('Division by zero')
      return this.scaled(1 / other, (x) => x / other)
    }
    requireArithmetic(this, 'divided')
    requireArithmetic(other, 'divided')
    const unit = this.unit.div(other.unit)
    const [a, b] = [this.value, other.value]
    if (b === 0) throw new RangeError('Division by zero')
    const sa = this.sigma
    const sb = other.sigma
    const sigma = sa === null || sb === null ? null : Math.hypot(sa / b, (a / b) * (sb / b))
    return new Quantity(a / b, unit, sigma === null ? null : symmetric(sigma))
  }

  /** To a power, with first-order propagation: sigma times |n a^(n-1)|. */
  pow(n: number): Quantity {
    requireArithmetic(this, 'raised to a power')
    const unit = this.unit.pow(n)
    const s = this.sigma
    const sigma = s === null ? null : s === 0 || n === 0 ? 0 : Math.abs(n * this.value ** (n - 1)) * s
    return new Quantity(this.value ** n, unit, sigma === null ? null : symmetric(sigma))
  }

  /** The negative of the quantity. Plus and minus swap, as do upper and lower limits. */
  negate(): Quantity<K> {
    return this.scaled(-1, (x) => -x)
  }

  /**
   * The quantity with a symmetric sigma in place of asymmetric errors or percentiles: the
   * larger side (the API's rule for its derived values), or the mean of the two. Null when
   * either side is unknown.
   */
  symmetrized(rule: SymmetrizeRule = 'larger'): Quantity<K> {
    const u = this.uncertainty
    if (!u || u.kind === 'symmetric') return this
    const [up, down] = u.kind === 'asymmetric'
      ? [u.plus, u.minus === null ? null : -u.minus]
      : [u.p84 === null ? null : u.p84 - this.value, u.p16 === null ? null : this.value - u.p16]
    const sigma = up === null || down === null ? null : rule === 'larger' ? Math.max(up, down) : (up + down) / 2
    return new Quantity(this.value, this.unit, sigma === null ? null : symmetric(sigma), this.limit)
  }

  /**
   * -1, 0 or 1 as this quantity is less than, equal to or greater than the other, uncertainties
   * aside. A magnitude and a dex don't compare: mag runs the other way, so neither order would
   * be the obvious one.
   */
  compare<Q extends Quantity<string>>(this: Q, other: Quantity<KindOfQuantity<Q>>): number {
    const a = this.unit.log
    const b = (other as Quantity<string>).unit.log
    if (a && b && a.type !== b.type) throw new UnitConversionError('A magnitude and a dex don\'t compare: convert one first')
    return Math.sign(this.value - (other as Quantity<string>).to(this.unit).value)
  }

  /** "1.2 ± 0.1 mas", "0.5 +0.2 -0.1 M_jup", "< 3 M_earth". */
  toString(): string {
    const u = this.uncertainty
    let error = ''
    if (u?.kind === 'symmetric') error = ` ± ${u.value}`
    else if (u?.kind === 'asymmetric') error = ` +${u.plus ?? '?'} ${u.minus === null ? '-?' : plain(u.minus) === 0 ? '-0' : u.minus}`
    else if (u?.kind === 'percentiles') error = ` (p16 ${u.p16 ?? '?'}, p84 ${u.p84 ?? '?'})`
    const limit = this.limit === 'upper' ? '< ' : this.limit === 'lower' ? '> ' : ''
    const unit = this.unit.toString()
    return `${limit}${this.value}${error}${unit ? ` ${unit}` : ''}`
  }

  toJSON(): QuantityJSON {
    const unit = this.unit.toString()
    return {
      value: this.value,
      unit: unit === '' ? null : unit,
      uncertainty: this.uncertainty,
      ...(this.limit ? { limit: this.limit } : {}),
    }
  }

  /** Scaled by a number: exact, carrying every form of uncertainty and the limit. */
  private scaled(factor: number, map: (x: number) => number): Quantity<K> {
    if (!Number.isFinite(factor)) throw new RangeError(`A quantity can only be scaled by a finite number, not ${factor}`)
    if (this.unit.log) throw new UnitConversionError(`${this.unit} is logarithmic: scaling it by a number isn't defined`)
    return transform(this, this.unit, map, (dx) => map(dx), factor < 0)
  }
}

/** The kind of a quantity type: KindOfQuantity<Quantity<"length">> is "length". */
export type KindOfQuantity<Q> = Q extends Quantity<infer K> ? K : never

/** Refuses limits, asymmetric errors and percentiles, which first-order propagation doesn't define. */
function requireArithmetic(q: Quantity<string>, verb: string): void {
  if (q.limit) {
    throw new UncertaintyError(
      `${q} is ${q.limit === 'upper' ? 'an upper' : 'a lower'} limit and can't be ${verb}: `
        + 'only unit conversion and scaling by a number keep a limit',
    )
  }
  const u = q.uncertainty
  if (u && u.kind !== 'symmetric') {
    throw new UncertaintyError(
      `${q} has ${u.kind === 'asymmetric' ? 'asymmetric errors' : 'percentiles'} and can't be ${verb}: `
        + 'first-order propagation needs a symmetric sigma. Call symmetrized("larger") or symmetrized("mean") first',
    )
  }
}

/** a + sign × b, in a's unit. */
function add(a: Quantity<string>, b: Quantity<string>, sign: 1 | -1): Quantity<string> {
  const verb = sign > 0 ? 'added' : 'subtracted'
  requireArithmetic(a, verb)
  requireArithmetic(b, verb)
  if (a.unit.log || b.unit.log) return addLogarithmic(a, b, sign)
  const factor = b.unit.to(a.unit)
  const sb = b.sigma
  const sigma = quadrature(a.sigma, sb === null ? null : factor * sb)
  return new Quantity(a.value + sign * factor * b.value, a.unit, sigma === null ? null : symmetric(sigma))
}

/**
 * mag ± mag (a color) and dex ± dex, the second converted to the first's scale. log10 of a unit
 * with a dimension isn't added yet: its sum is log10 of a product.
 */
function addLogarithmic(a: Quantity<string>, b: Quantity<string>, sign: 1 | -1): Quantity<string> {
  const la = a.unit.log
  const lb = b.unit.log
  if (!la || !lb) throw new UnitConversionError(`A logarithmic and a linear quantity can't be added: ${a} and ${b}`)
  if (la.physical.kind !== 'dimensionless' || lb.physical.kind !== 'dimensionless') {
    throw new UnitConversionError(`Adding or subtracting ${a.unit} and ${b.unit} isn't built yet: only mag and dex`)
  }
  // b in plain mag or dex, as a is written, so a ratio inside b's unit (log10(R_sun/R_earth)) counts.
  const plainB = b.to(Unit.logarithmic(la.type, DIMENSIONLESS))
  const sigma = quadrature(a.sigma, plainB.sigma)
  return new Quantity(a.value + sign * plainB.value, a.unit, sigma === null ? null : symmetric(sigma))
}

/**
 * A quantity: `q(10, "ly")`, `q(1.2, "mas", { sigma: 0.1 })`. Typed by the unit's kind where
 * the type system knows it.
 */
export function q<const S extends string>(value: number, unit: S, options?: QuantityOptions): Quantity<KindOf<S>>
export function q<K extends string>(value: number, unit: Unit<K>, options?: QuantityOptions): Quantity<K>
export function q(value: number, unit: string | Unit, options: QuantityOptions = {}): Quantity {
  if (options.sigma !== undefined && options.uncertainty !== undefined) {
    throw new TypeError('Give sigma or uncertainty, not both')
  }
  const uncertainty = options.sigma !== undefined ? symmetric(options.sigma) : options.uncertainty ?? null
  return new Quantity(value, typeof unit === 'string' ? parseUnit(unit) : unit, uncertainty, options.limit ?? null)
}

/** A measurement as the Arcosmos API returns it (only the fields read here). */
export interface MeasurementLike {
  readonly value: number | string
  readonly unit: string | null
  readonly uncertainty?: Uncertainty | { readonly kind: 'error_ellipse' } | null
  readonly limit?: Limit | null
}

/**
 * A quantity from one of the API's measurements, with its uncertainty and limit. A label
 * (such as a spectral type) and a position's error ellipse aren't quantities, and throw.
 */
export function fromMeasurement(measurement: MeasurementLike): Quantity {
  if (typeof measurement.value !== 'number') {
    throw new TypeError(`"${measurement.value}" is a label, not a number`)
  }
  const u = measurement.uncertainty ?? null
  if (u?.kind === 'error_ellipse') throw new TypeError('An error ellipse belongs to a position, not to one value')
  return new Quantity(measurement.value, parseUnit(measurement.unit ?? ''), u, measurement.limit ?? null)
}

const NUMBER = String.raw`(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?`
const QUANTITY = new RegExp(String.raw`^\s*([-+]?${NUMBER})(?:\s*(?:±|\+/-|\+-)\s*(${NUMBER}))?\s*(.*?)\s*$`)

/**
 * A quantity from text: "10 ly", "-1.46 mag", "1.2 ± 0.1 mas" (or "+/-"). A number alone is
 * dimensionless. Throws a QuantityParseError, or a UnitParseError for an unknown unit.
 */
export function parseQuantity(text: string): Quantity {
  const match = QUANTITY.exec(text)
  if (!match) throw new QuantityParseError(`"${text}" isn't a number and a unit, such as "10 ly"`)
  const [, value, sigma, unitText] = match
  return q(Number(value), parseUnit(unitText ?? ''), sigma === undefined ? {} : { sigma: Number(sigma) })
}
