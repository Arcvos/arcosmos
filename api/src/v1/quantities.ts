// Quantities written in query parameters as a number and a unit, such as "10 ly". A unit
// is always required: a bare number would leave the reader to guess which one was meant.
//
// Each kind of quantity (a Dimension) has a canonical unit, the one the hosted catalog
// publishes, so a bound is converted once and then compared with the published values
// as they are. The units and their factors come from @arcosmos/astronomy, which defines
// them from exact constants (IAU 2012 B2, IAU 2015 B2 and B3: a mass ratio is a ratio of
// GMs) and checks them against Astropy. The NASA Exoplanet Archive's Jupiter and Earth
// columns agree with its ratios (11.209 and 317.83) to the digits the archive publishes.
import { unit } from '@arcosmos/astronomy'
import { z } from '@hono/zod-openapi'

/** A kind of quantity: the unit values are compared in, and each unit accepted for it. */
export interface Dimension<C extends string = string, U extends string = string> {
  /** The unit the catalog publishes the quantity in. */
  canonical: C
  /** Each accepted unit, as a multiple of the canonical unit. */
  units: Readonly<Record<U, number>>
  /** A number and one of the units. No regex flags: the OpenAPI document copies the pattern. */
  pattern: RegExp
}

/**
 * A dimension whose values are zero or more, or with `signed`, of either sign (a leading
 * `-` or `+`), accepting `symbols` in that order. The unsigned pattern is the one every
 * dimension had before signed ones.
 */
function dimension<const C extends string, const U extends string>(
  canonical: C, symbols: readonly U[], { signed = false } = {},
): Dimension<C, U> {
  const target = unit(canonical)
  // A magnitude converts to nothing else here, and its factor to itself is 1.
  const units = Object.fromEntries(
    symbols.map((s) => [s, (s as string) === canonical ? 1 : unit(s).to(target)]),
  ) as Record<U, number>
  // Unit symbols are letters and underscores, so they need no escaping.
  const number = signed ? '[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)' : '\\d+(?:\\.\\d*)?|\\.\\d+'
  return { canonical, units, pattern: new RegExp(`^\\s*(${number})\\s*(${symbols.join('|')})\\s*$`) }
}

/** Distances, in parsecs. */
export const DISTANCE = dimension('pc', ['pc', 'ly'])
export const PC_PER_LY = DISTANCE.units.ly
/** Planet radii, in Earth equatorial radii. */
export const PLANET_RADIUS = dimension('R_earth', ['R_earth', 'R_jup'])
/** Planet masses, in Earth masses. */
export const PLANET_MASS = dimension('M_earth', ['M_earth', 'M_jup'])
/** Orbital periods, in days. `yr` is a Julian year. */
export const PERIOD = dimension('d', ['d', 'h', 'yr'])
/** Temperatures, in kelvin. */
export const TEMPERATURE = dimension('K', ['K'])
/** Stellar flux a planet receives, relative to the flux Earth receives from the Sun. */
export const INSOLATION = dimension('S_earth', ['S_earth'])
/**
 * Magnitudes, and colors (differences of two magnitudes). Signed: the brightest stars have
 * negative magnitudes, and blue stars negative colors.
 */
export const MAGNITUDE = dimension('mag', ['mag'], { signed: true })
/** Angles on the sky, in degrees. */
export const ANGLE = dimension('deg', ['arcsec', 'arcmin', 'deg'])
/** Parallaxes, in milliarcseconds, as Gaia publishes them. */
export const PARALLAX = dimension('mas', ['mas', 'arcsec'])

export interface Quantity<U extends string = string> {
  value: number
  unit: U
  /** The value in the dimension's canonical unit. */
  canonical: number
}

/** "1.5 R_jup", "300K", or null when the text isn't a quantity of this dimension. */
export function parseQuantity<U extends string>(dim: Dimension<string, U>, text: string): Quantity<U> | null {
  const match = dim.pattern.exec(text)
  if (!match) return null
  const value = Number(match[1])
  const unit = match[2] as U
  return { value, unit, canonical: value * dim.units[unit] }
}

/** The accepted units as a phrase: "R_earth or R_jup", or "`R_earth` or `R_jup`" for Markdown. */
export function unitList(dim: Dimension, markdown = false): string {
  const symbols = Object.keys(dim.units).map((u) => (markdown ? `\`${u}\`` : u))
  return symbols.length === 1 ? symbols[0] : `${symbols.slice(0, -1).join(', ')} or ${symbols.at(-1)}`
}

/**
 * An optional query parameter holding a quantity of `dim`, zero or more (of either sign
 * for a signed dimension such as MAGNITUDE): a number and a unit. A bare number is
 * rejected. Parse it with parseQuantity once validated.
 */
export function quantityParam(name: string, dim: Dimension, example: string) {
  // 64 characters keeps the number finite.
  return z.string()
    .max(64, `${name} must be at most 64 characters.`)
    .regex(dim.pattern, `${name} must be a number and a unit (${unitList(dim)}), such as "${example}".`)
    .optional()
    .openapi({ example })
}

type EchoShape<C extends string, U extends string> =
  { value: z.ZodNumber; unit: z.ZodEnum<{ [K in U]: K }> } & { [K in C]: z.ZodNumber }

/**
 * How metadata echoes a parsed quantity: as given, and in the canonical unit under that
 * unit's name, as `{ value: 50, unit: "ly", pc: 15.33 }`.
 */
export function quantityEchoSchema<C extends string, U extends string>(dim: Dimension<C, U>) {
  const shape = {
    value: z.number().openapi({ description: 'The value as given.' }),
    unit: z.enum(Object.keys(dim.units) as [U, ...U[]]).openapi({ description: 'The unit as given.' }),
    [dim.canonical]: z.number().openapi({ description: `The value in ${dim.canonical}, the unit it is compared in.` }),
  } as unknown as EchoShape<C, U>
  return z.object(shape)
}

export function echoQuantity<C extends string, U extends string>(dim: Dimension<C, U>, q: Quantity<U>) {
  return { value: q.value, unit: q.unit, [dim.canonical]: q.canonical } as { value: number; unit: U } & { [K in C]: number }
}

// --- Distances (GET /objects/{identifier}/nearby) --------------------------------------

export interface Distance {
  value: number
  unit: 'pc' | 'ly'
  /** The distance in parsecs. */
  pc: number
}

/** "10 ly", "3.2pc", or null when the text isn't a distance. */
export function parseDistance(text: string): Distance | null {
  const q = parseQuantity(DISTANCE, text)
  return q && { value: q.value, unit: q.unit, pc: q.canonical }
}

/** A query parameter holding a positive distance of at most `maxPc` parsecs. */
export function distanceParam(name: string, maxPc: number) {
  const maxLy = Math.floor(maxPc / PC_PER_LY)
  return z.string()
    .regex(DISTANCE.pattern, `${name} must be a distance with a unit, such as "10 ly" or "3 pc".`)
    .refine((text) => {
      const distance = parseDistance(text)
      return distance === null || (distance.pc > 0 && distance.pc <= maxPc)
    }, `${name} must be more than 0 and at most ${maxPc} pc (${maxLy} ly).`)
}
