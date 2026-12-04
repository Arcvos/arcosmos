// ERFA's macros and the types the translations share. Not exported from the package, except
// the vector and matrix types. Translated from ERFA 2.0.1 (erfam.h); see LICENSE.

/** A p-vector: three numbers. */
export type Vec3 = readonly [number, number, number]

/** An r-matrix: three rows of three. */
export type Mat3 = readonly [Vec3, Vec3, Vec3]

/** A pv-vector: a position and a velocity. */
export type PV = readonly [Vec3, Vec3]

/** ERFA_DINT: truncate to a whole number, toward zero. */
export function dint(a: number): number {
  return a < 0.0 ? Math.ceil(a) : Math.floor(a)
}

/** ERFA_DNINT: round to the nearest whole number, halves away from zero. */
export function dnint(a: number): number {
  return Math.abs(a) < 0.5 ? 0.0 : a < 0.0 ? Math.ceil(a - 0.5) : Math.floor(a + 0.5)
}

/** ERFA_DSIGN: the magnitude of a with the sign of b. */
export function dsign(a: number, b: number): number {
  return b < 0.0 ? -Math.abs(a) : Math.abs(a)
}

/** C's fmod: the remainder with the sign of the dividend, as JavaScript's % gives it. */
export function fmod(a: number, b: number): number {
  return a % b
}

/** ERFA_GMAX: the larger of two numbers, as the macro compares them. */
export function gmax(a: number, b: number): number {
  return a > b ? a : b
}

/**
 * C's integer division (int or long operands): the quotient truncated toward zero, so -7/2 is
 * -3. Exact for |a| < 2^53, and never -0. C's long is 32 bits on Windows and 64 elsewhere;
 * this is the 64-bit result.
 */
export function idiv(a: number, b: number): number {
  const q = Math.trunc(a / b)
  return q === 0 ? 0 : q
}
