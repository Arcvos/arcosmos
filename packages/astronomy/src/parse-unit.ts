// Reading units from text: "km/s", "mas/yr", "erg/(cm^2 s)", "m s-1", "log10(cm/s^2)".
//
// Symbols are multiplied by a space or `*`, and divided by `/`. A power follows `^` or `**`,
// or is written straight after the symbol ("m2", "s-1"), and may be a fraction: "m^(1/2)",
// "m^0.5" (written back as a fraction). After a `/`, a product needs parentheses: "W/(m^2 Hz)", or "W/m^2/Hz". Read either
// way, "W/m^2 Hz" is a guess, so it's an error rather than a choice made silently.
//
// mag and dex are logarithmic, and so is log10(X), Astropy's dex(X) (also read here). A
// logarithmic unit can't be part of a product.
import { UnitParseError } from './errors.ts'
import type { KindOf } from './kinds.ts'
import { DIMENSIONLESS, type Kind, REGISTRY, Unit, symbolUnit } from './units.ts'

type Token =
  | { readonly type: 'symbol'; readonly text: string; readonly power: number | null }
  | { readonly type: 'number'; readonly text: string }
  | { readonly type: 'log' }
  | { readonly type: '(' | ')' | '/' | '*' | '^' | ' ' }

const SYMBOL = /^[A-Za-z_µμ]+/
const ATTACHED_POWER = /^[-+]?\d+(?![.\d])/
const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?/

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let rest = text
  while (rest.length) {
    const c = rest[0]
    if (/^\s/.test(rest)) {
      rest = rest.replace(/^\s+/, '')
      tokens.push({ type: ' ' })
    } else if (rest.startsWith('**')) {
      tokens.push({ type: '^' })
      rest = rest.slice(2)
    } else if (c === '(' || c === ')' || c === '/' || c === '*' || c === '^') {
      tokens.push({ type: c })
      rest = rest.slice(1)
    } else if (/^(?:log10|dex)\s*\(/.test(rest)) {
      tokens.push({ type: 'log' })
      rest = rest.replace(/^(?:log10|dex)\s*/, '')
    } else {
      const symbol = SYMBOL.exec(rest)?.[0]
      if (symbol) {
        rest = rest.slice(symbol.length)
        const power = ATTACHED_POWER.exec(rest)?.[0]
        if (power) rest = rest.slice(power.length)
        tokens.push({ type: 'symbol', text: symbol.replace(/[µμ]/g, 'u'), power: power ? Number(power) : null })
        continue
      }
      const number = NUMBER.exec(rest)?.[0]
      if (!number) throw new UnitParseError(`Unexpected "${c}" in the unit "${text}"`)
      tokens.push({ type: 'number', text: number })
      rest = rest.slice(number.length)
    }
  }
  // A space is a product only between two factors: drop it at either end and around operators.
  return tokens.filter((token, i) => {
    if (token.type !== ' ') return true
    const before = tokens[i - 1]?.type
    const after = tokens[i + 1]?.type
    const operand = (t: Token['type'] | undefined) => t === 'symbol' || t === 'number' || t === 'log'
    return (before === ')' || operand(before)) && (after === '(' || operand(after))
  }).map((token): Token => (token.type === ' ' ? { type: '*' } : token))
}

class Parser {
  private i = 0
  private readonly tokens: Token[]
  private readonly text: string

  constructor(tokens: Token[], text: string) {
    this.tokens = tokens
    this.text = text
  }

  parse(): Unit {
    if (this.tokens.length === 0) return DIMENSIONLESS
    const unit = this.expression(true)
    if (this.i < this.tokens.length) throw this.error(`Unexpected "${this.describe(this.tokens[this.i])}"`)
    return unit
  }

  /** A product, then any number of `/ factor`. */
  private expression(top: boolean): Unit {
    let unit = this.product(top)
    while (this.peek()?.type === '/') {
      this.i++
      unit = this.combine(unit, this.factor(false), 'div')
      if (this.peek()?.type === '*') {
        throw this.error('After "/", put a product in parentheses: write "W/(m^2 Hz)" or "W/m^2/Hz"')
      }
    }
    return unit
  }

  private product(top: boolean): Unit {
    let unit = this.factor(top)
    while (this.peek()?.type === '*') {
      this.i++
      unit = this.combine(unit, this.factor(false), 'times')
    }
    return unit
  }

  /** An atom and its power. A logarithmic unit is allowed only where it is the whole unit. */
  private factor(top: boolean): Unit {
    const token = this.next()
    let unit: Unit
    if (token?.type === 'symbol') {
      unit = this.symbol(token.text)
      if (token.power !== null) unit = this.power(unit, token.power)
    } else if (token?.type === 'number') {
      // Only the 1 of "1/s", or a 1 alone: "1 pc" would be a value misread as part of the unit.
      if (Number(token.text) !== 1 || !(this.peek()?.type === '/' || (top && this.atEnd()))) {
        throw this.error(`A number in a unit can only be the 1 of "1/s", not "${token.text}" here`)
      }
      unit = DIMENSIONLESS
    } else if (token?.type === 'log') {
      this.expect('(')
      const physical = this.expression(false)
      this.expect(')')
      unit = Unit.logarithmic('dex', physical)
    } else if (token?.type === '(') {
      unit = this.expression(false)
      this.expect(')')
    } else {
      throw this.error(token ? `Unexpected "${this.describe(token)}"` : 'The unit ends too soon')
    }
    if (this.peek()?.type === '^') {
      this.i++
      unit = this.power(unit, this.exponent())
    }
    if (unit.isLogarithmic && !(top && this.atEnd())) {
      throw this.error(`${unit} is logarithmic and can't be multiplied, divided or raised to a power`)
    }
    return unit
  }

  private symbol(text: string): Unit {
    if (text === 'mag' || text === 'dex') return Unit.logarithmic(text, DIMENSIONLESS)
    const entry = REGISTRY.get(text)
    if (!entry) throw this.error(`Unknown unit "${text}"`)
    return symbolUnit(text, entry)
  }

  /** A number, signed, or a fraction in parentheses: "2", "-1", "0.5", "(1/2)", "(-3/2)". */
  private exponent(): number {
    const token = this.next()
    if (token?.type === 'number') return Number(token.text)
    if (token?.type === '(') {
      const top = this.next()
      if (top?.type !== 'number') throw this.error('A power in parentheses must be a number or a fraction')
      let value = Number(top.text)
      if (this.peek()?.type === '/') {
        this.i++
        const bottom = this.next()
        if (bottom?.type !== 'number' || Number(bottom.text) === 0) throw this.error('A fractional power needs a non-zero denominator')
        value /= Number(bottom.text)
      }
      this.expect(')')
      return value
    }
    throw this.error('A power must follow "^"')
  }

  private power(unit: Unit, n: number): Unit {
    if (unit.isLogarithmic) throw this.error(`${unit} is logarithmic and can't be raised to a power`)
    return unit.pow(n)
  }

  private combine(a: Unit, b: Unit, op: 'times' | 'div'): Unit {
    if (a.isLogarithmic || b.isLogarithmic) {
      throw this.error(`${a.isLogarithmic ? a : b} is logarithmic and can't be multiplied or divided`)
    }
    return op === 'times' ? a.times(b) : a.div(b)
  }

  private atEnd(): boolean {
    return this.i >= this.tokens.length
  }

  private peek(): Token | undefined {
    return this.tokens[this.i]
  }

  private next(): Token | undefined {
    return this.tokens[this.i++]
  }

  private expect(type: '(' | ')'): void {
    const token = this.next()
    if (token?.type !== type) throw this.error(`Expected "${type}"`)
  }

  private describe(token: Token | undefined): string {
    if (!token) return 'the end'
    if (token.type === 'symbol' || token.type === 'number') return token.text
    return token.type === 'log' ? 'log10' : token.type
  }

  private error(message: string): UnitParseError {
    return new UnitParseError(`${message} (in the unit "${this.text}")`)
  }
}

const cache = new Map<string, Unit>()

/** Reads a unit from text, such as "km/s". Throws a UnitParseError for text it can't read. */
export function parseUnit(text: string): Unit {
  const cached = cache.get(text)
  if (cached) return cached
  const parsed = new Parser(tokenize(text), text).parse()
  if (cache.size >= 1000) cache.clear()
  cache.set(text, parsed)
  return parsed
}

/**
 * A unit from its text: `unit("km/s")`. Typed by its kind where the type system knows it; give
 * the kind to name it otherwise, checked when it runs: `unit("au/yr", "speed")`.
 */
export function unit<const S extends string>(text: S): Unit<KindOf<S>>
export function unit<K extends Kind>(text: string, kind: K): Unit<K>
export function unit(text: string, kind?: string): Unit {
  const parsed = parseUnit(text)
  if (kind !== undefined && parsed.kind !== kind) {
    throw new UnitParseError(`"${text}" is a unit of ${parsed.kind}, not ${kind}`)
  }
  return parsed
}
