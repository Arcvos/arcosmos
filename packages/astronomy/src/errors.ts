/** A unit written in a form the parser doesn't accept, or a symbol it doesn't know. */
export class UnitParseError extends Error {
  override readonly name = 'UnitParseError'
}

/** Two units of different kinds, such as a length and a time, which no factor converts. */
export class UnitConversionError extends Error {
  override readonly name = 'UnitConversionError'
}

/**
 * Arithmetic the uncertainties don't allow as given: an asymmetric error, percentiles, or a
 * limit, where first-order propagation isn't defined. The message says what to do instead.
 */
export class UncertaintyError extends Error {
  override readonly name = 'UncertaintyError'
}

/** Text that isn't a number followed by a unit. */
export class QuantityParseError extends Error {
  override readonly name = 'QuantityParseError'
}

/** Text that isn't a time: not ISO 8601, not a J or B year, or an impossible date. */
export class TimeParseError extends Error {
  override readonly name = 'TimeParseError'
}
