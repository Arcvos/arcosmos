// How a computed value is printed: rounded to what its uncertainty allows, as results are
// usually quoted. Published values are printed as published; these are for values computed
// from them, so every client rounds a derived value the same way.

/**
 * A computed value and its one-sigma error, rounded as results are usually quoted: the error
 * to two significant digits and the value to the same place. 46.3523 ± 0.8641 becomes
 * "46.35" and "0.86", 694.01 ± 88.20 becomes "694" and "88", 1234.5 ± 156 becomes "1230" and
 * "160", and 2 ± 0.0996 becomes "2.00" and "0.10". Trailing zeros are kept: they say how
 * precise the value is. Null when the error isn't a positive finite number, for the caller to
 * print the value in full.
 */
export function roundToUncertainty(value: number, error: number): { value: string; error: string } | null {
  if (!Number.isFinite(value) || !Number.isFinite(error) || !(error > 0)) return null
  // The place of the error's second significant digit: 0.86 -> 2 decimals, 88 -> 0, 156 -> -1.
  let decimals = 1 - Math.floor(Math.log10(error))
  // An error that rounds up to a third digit (0.0996 to 0.100) has two at the next place up.
  if (Math.round(error * 10 ** decimals) >= 100) decimals -= 1
  const round = (x: number) => {
    if (decimals >= 0) return x.toFixed(decimals)
    const step = 10 ** -decimals
    return String(Math.round(x / step) * step)
  }
  return { value: round(value), error: round(error) }
}

/**
 * A computed value with no error to round to, to a few significant digits: for a value whose
 * inputs were published without errors. 2158.38 becomes "2160". Mark it as approximate.
 */
export function roundToSignificant(value: number, digits = 3): string {
  return String(Number(value.toPrecision(digits)))
}
