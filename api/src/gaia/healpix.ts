// HEALPix helpers for finding Gaia tiles and row groups on the sky.
//
// @hscmap/healpix computes nested pixel indices with 32-bit integer operations, which
// are exact up to order 15 (pixels about 6 arcsec across). That's fine for choosing
// tiles and row groups; exact filtering uses each source's own coordinates.
import { ang2pix_nest, ang2vec, pix2ang_nest, query_disc_inclusive_nest } from '@hscmap/healpix'

const RAD = Math.PI / 180

export const MAX_ORDER = 15
/** Order of the _healpix_29 column: the nested pixel of each source at order 29. */
export const INDEX_ORDER = 29

function checkOrder(order: number): void {
  if (!Number.isInteger(order) || order < 0 || order > MAX_ORDER) {
    throw new RangeError(`HEALPix order ${order} is outside 0..${MAX_ORDER}`)
  }
}

function normalizeRa(raDeg: number): number {
  return ((raDeg % 360) + 360) % 360
}

/** Nested pixel containing a position. */
export function pixelAt(order: number, raDeg: number, decDeg: number): number {
  checkOrder(order)
  return ang2pix_nest(2 ** order, (90 - decDeg) * RAD, normalizeRa(raDeg) * RAD)
}

/** Centre of a nested pixel, in degrees. */
export function pixelCentre(order: number, pixel: number): { ra: number; dec: number } {
  checkOrder(order)
  const { theta, phi } = pix2ang_nest(2 ** order, pixel)
  return { ra: phi / RAD, dec: 90 - theta / RAD }
}

/** Every nested pixel at `order` that overlaps a disc (a superset of the disc). */
export function discPixels(order: number, raDeg: number, decDeg: number, radiusDeg: number): number[] {
  checkOrder(order)
  const pixels: number[] = []
  const centre = ang2vec((90 - decDeg) * RAD, normalizeRa(raDeg) * RAD)
  query_disc_inclusive_nest(2 ** order, centre, radiusDeg * RAD, (p) => pixels.push(p))
  return pixels
}

/**
 * An order fine enough to bound a disc tightly (pixels about an eighth of the radius),
 * so a cone covers a few hundred pixels at most.
 */
export function queryOrder(radiusDeg: number): number {
  const order = Math.floor(Math.log2(468.8 / radiusDeg))
  return Math.min(MAX_ORDER, Math.max(0, order))
}

/** Inclusive range of order-29 indices inside one pixel. */
export function index29Range(order: number, pixel: number): [bigint, bigint] {
  const shift = BigInt(2 * (INDEX_ORDER - order))
  const start = BigInt(pixel) << shift
  return [start, start + (1n << shift) - 1n]
}

/** Sort and merge inclusive ranges that overlap or touch. */
export function mergeRanges(ranges: [bigint, bigint][]): [bigint, bigint][] {
  const sorted = [...ranges].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const merged: [bigint, bigint][] = []
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1] + 1n) {
      if (end > last[1]) last[1] = end
    } else {
      merged.push([start, end])
    }
  }
  return merged
}

/** Great-circle separation in degrees (haversine, accurate at small angles). */
export function separationDeg(ra1: number, dec1: number, ra2: number, dec2: number): number {
  const sinDDec = Math.sin(((dec2 - dec1) * RAD) / 2)
  const sinDRa = Math.sin(((ra2 - ra1) * RAD) / 2)
  const h = sinDDec * sinDDec + Math.cos(dec1 * RAD) * Math.cos(dec2 * RAD) * sinDRa * sinDRa
  return (2 * Math.asin(Math.min(1, Math.sqrt(h)))) / RAD
}
