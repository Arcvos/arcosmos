// The kind of a unit, as the type system sees it. `q(10, "ly")` is a Quantity<"length">, so
// adding a time to it, or converting it to km/s, is a compile error. The type system knows each
// symbol, every prefixed symbol, and the common compound units below. Any other unit still
// works at run time, typed by its kind only as a string; `unit(text, kind)` or Quantity.as
// names the kind, checked when it runs.
import type { DEFINITIONS, Kind, LinearKind, PREFIXES, Unit } from './units.ts'

type Definitions = typeof DEFINITIONS
type Canonical = keyof Definitions

/** Each canonical symbol and alias, with its kind. */
type SymbolKinds = { [S in Canonical]: Definitions[S]['kind'] } & {
  [S in Canonical as Definitions[S] extends { aliases: readonly (infer A extends string)[] } ? A : never]:
    Definitions[S]['kind']
}

type Prefix = keyof typeof PREFIXES
type Prefixable = { [S in Canonical]: Definitions[S] extends { prefixes: true } ? S : never }[Canonical]

/** Logarithmic symbols. */
export const LOG_KINDS = { mag: 'magnitude', dex: 'dex' } as const

/**
 * Compound units written often enough that the type system should know their kind. Written
 * exactly as here; the same unit written another way is typed as any Kind.
 */
export const COMPOUND_KINDS = {
  '': 'dimensionless',
  'km/s': 'speed',
  'm/s': 'speed',
  'cm/s': 'speed',
  'au/d': 'speed',
  'mas/yr': 'angular speed',
  'arcsec/yr': 'angular speed',
  'deg/d': 'angular speed',
  'cm/s^2': 'acceleration',
  'm/s^2': 'acceleration',
  'W/m^2': 'energy flux',
  'erg/(cm^2 s)': 'energy flux',
  'erg/s': 'power',
  'g/cm^3': 'mass density',
  'kg/m^3': 'mass density',
  'deg^2': 'solid angle',
  'arcmin^2': 'solid angle',
  'arcsec^2': 'solid angle',
  'log10(L_sun)': 'log(power)',
  'log10(cm/s^2)': 'log(acceleration)',
} as const satisfies Record<string, Kind>

type LogKinds = typeof LOG_KINDS
type CompoundKinds = typeof COMPOUND_KINDS

/** The kinds a prefixed symbol could have: "km" is "length"; never when no prefix fits. */
type PrefixedKind<S extends string, P extends Prefix = Prefix> = P extends Prefix
  ? S extends `${P}${infer B extends Prefixable}` ? SymbolKinds[B] : never
  : never

/** The kind of log10 of a unit of kind K: "log(power)" for log10(W). */
type LogKindOf<K> = [K] extends [LinearKind] ? `log(${K & LinearKind})` : Kind

/** The kind of a unit written as S, or Kind when the type system can't tell. */
export type KindOf<S extends string> = string extends S ? Kind
  : S extends keyof SymbolKinds ? SymbolKinds[S]
  : S extends keyof LogKinds ? LogKinds[S]
  : S extends keyof CompoundKinds ? CompoundKinds[S]
  : S extends `log10(${infer X})` ? LogKindOf<KindOf<X>>
  : [PrefixedKind<S>] extends [never] ? Kind
  : PrefixedKind<S>

/** Every unit the type system knows, with its kind. */
type KnownSymbols = keyof SymbolKinds | `${Prefix}${Prefixable}` | keyof LogKinds | keyof CompoundKinds

/** The units of kind K the type system knows, for completion and checking: SymbolOf<"length"> includes "pc" and "km". */
export type SymbolOf<K extends string> =
  | { [S in keyof SymbolKinds]: SymbolKinds[S] extends K ? S : never }[keyof SymbolKinds]
  | { [B in Prefixable]: SymbolKinds[B] extends K ? `${Prefix}${B}` : never }[Prefixable]
  | { [S in keyof LogKinds]: LogKinds[S] extends K ? S : never }[keyof LogKinds]
  | { [S in keyof CompoundKinds]: CompoundKinds[S] extends K ? S : never }[keyof CompoundKinds]
  | (K extends `log(${infer L extends LinearKind})` ? `log10(${SymbolOf<L>})` : never)

/** The kinds a quantity of kind K converts to: its own, and magnitudes and dex to each other. */
export type ConvertibleKind<K extends string> =
  | K
  | (K extends 'magnitude' ? 'dex' : never)
  | (K extends 'dex' ? 'magnitude' : never)

/**
 * The kinds a quantity of kind K converts to with `to`: ConvertibleKind's, and between log10 of
 * a unit and the unit, and mag and dex and a plain number.
 */
export type ConversionKind<K extends string> =
  | ConvertibleKind<K>
  | (K extends `log(${infer L extends LinearKind})` ? L : never)
  | (K extends Exclude<LinearKind, 'dimensionless'> ? `log(${K})` : never)
  | (K extends 'magnitude' | 'dex' ? 'dimensionless' : never)
  | (K extends 'dimensionless' ? 'magnitude' | 'dex' : never)

/**
 * What a unit argument of kind K may be: a known unit of that kind, written out, for a known
 * kind; any text for a kind the type system can't tell.
 */
export type UnitText<K extends string> = string extends K ? string : SymbolOf<K>

/** A unit a quantity of kind K converts to, as text or a Unit. */
export type UnitTarget<K extends string> = UnitText<ConversionKind<K>> | Unit<ConversionKind<K>>

/** The kind of a unit given as text or as a Unit. */
export type TargetKind<T> = T extends Unit<infer K> ? K : T extends string ? KindOf<T> : Kind

export type { KnownSymbols }
