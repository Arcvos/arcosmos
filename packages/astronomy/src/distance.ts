// Distances from parallaxes, and the distance modulus, as Astropy's Distance gives them
// (Distance(parallax=...) and Distance.distmod). Each comes in two forms: on quantities, with
// the error propagated to first order as any computation here is, and on plain numbers, for
// many stars at once (a map's, a diagram's), as moveStar is for applySpaceMotion.
//
// 1 / parallax is biased once the parallax error is more than about a tenth of the parallax,
// and a parallax of zero or less gives no distance at all. These helpers don't correct for
// either: they compute what Astropy computes.
import { type Quantity, q, requireArithmetic } from './quantity.ts'

/** 1000 pc mas: a parallax of 1 mas is 1000 pc away. Exact. */
const PARSEC_MAS = q(1000, 'pc mas', { sigma: 0 })

/**
 * The distance a parallax puts a star at, 1 / parallax, in parsecs: Astropy's
 * Distance(parallax=...). Its error is propagated to first order, d × sigma / parallax. A
 * parallax of zero or less gives no distance and throws (Astropy refuses a negative one), as
 * do a limit, asymmetric errors and percentiles, as in any arithmetic here.
 */
export function distanceFromParallax(parallax: Quantity<'angle'>): Quantity<'length'> {
  requireArithmetic(parallax, 'turned into a distance')
  if (!(parallax.value > 0)) {
    throw new RangeError(`A parallax of ${parallax} gives no distance: only a positive parallax does`)
  }
  return PARSEC_MAS.div(parallax).as('length').to('pc')
}

/**
 * The distance modulus, 5 log10(d / 10 pc), in magnitudes: Astropy's Distance.distmod. An
 * absolute magnitude is the apparent magnitude less it. Its error is propagated to first
 * order, 5 / ln 10 × sigma / d. A distance of zero or less throws, as do a limit, asymmetric
 * errors and percentiles.
 */
export function distanceModulus(distance: Quantity<'length'>): Quantity<'magnitude'> {
  requireArithmetic(distance, 'turned into a distance modulus')
  const pc = distance.to('pc')
  if (!(pc.value > 0)) {
    throw new RangeError(`A distance of ${distance} has no distance modulus: only a positive distance does`)
  }
  const sigma = pc.sigma === null ? null : (5 / Math.LN10) * pc.sigma / pc.value
  return q(distanceModulusPc(pc.value), 'mag', sigma === null ? {} : { sigma })
}

/**
 * 1000 / parallax: the distance in parsecs for a parallax in mas, on plain numbers. NaN for a
 * parallax of zero or less, which gives no distance.
 */
export function parallaxDistancePc(parallaxMas: number): number {
  return parallaxMas > 0 ? 1000 / parallaxMas : NaN
}

/**
 * 5 log10(d / 10 pc): the distance modulus in magnitudes for a distance in parsecs, on plain
 * numbers, as Astropy computes it. NaN for a distance of zero or less.
 */
export function distanceModulusPc(distancePc: number): number {
  return distancePc > 0 ? 5 * Math.log10(distancePc) - 5 : NaN
}
