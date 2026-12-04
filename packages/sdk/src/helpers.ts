// Responses stay JSON, as the API sends them. These turn the parts that are values into
// @arcosmos/astronomy's types, to convert units, propagate errors or change frames.
import {
  type Kind, type MeasurementLike, type MotionInput, type Quantity, type SkyCoord, fromMeasurement, q, skyCoord as coordinate,
  time,
} from '@arcosmos/astronomy'

/**
 * A measurement as a Quantity, with its uncertainty and limit:
 *
 * ```ts
 * const parallax = quantity(m, 'angle') // Quantity<'angle'>, or throws if it isn't an angle
 * parallax.to('arcsec')
 * ```
 *
 * Give the kind to have the type say what it is; it is checked when it runs. The error
 * ellipse SIMBAD gives a proper motion is kept, and follows a change of unit. A label (a
 * spectral type) isn't a quantity, and throws.
 */
export function quantity(measurement: MeasurementLike): Quantity
export function quantity<K extends Kind>(measurement: MeasurementLike, kind: K): Quantity<K>
export function quantity(measurement: MeasurementLike, kind?: Kind): Quantity {
  const value = fromMeasurement(measurement)
  return kind === undefined ? value : value.as(kind)
}

/** A position as the API gives one: ICRS degrees, at a Julian epoch or none. */
export interface PositionLike {
  readonly ra: number
  readonly dec: number
  readonly unit: 'deg'
  readonly frame: string | null
  readonly epoch: number | null
}

/** A star's distance and motion, any of them optional, for `skyCoord`. Without uncertainties. */
export interface SkyMotion extends MotionInput {
  readonly pmRaCosdec?: Quantity<'angular speed'>
  readonly pmDec?: Quantity<'angular speed'>
}

/**
 * A position as a SkyCoord in ICRS, its `obstime` the position's epoch (a Julian year, in TT):
 *
 * ```ts
 * const { data } = await astro.objects.get('Vega')
 * skyCoord(data.position!).galactic
 * ```
 *
 * Give its distance and motion, chosen from the object's measurements, to move it with
 * `applySpaceMotion`. A SkyCoord takes no uncertainties yet, so pass plain values. A position
 * whose frame isn't ICRS throws.
 */
export function skyCoord(position: PositionLike, motion: SkyMotion = {}): SkyCoord {
  if (position.frame === null || position.frame.toUpperCase() !== 'ICRS') {
    throw new TypeError(`This position's frame is ${position.frame === null ? 'not stated' : position.frame}, not ICRS`)
  }
  if (position.unit !== 'deg') throw new TypeError(`A position in ${String(position.unit)} isn't one the API gives`)
  const obstime = motion.obstime ?? (position.epoch === null ? undefined : time(position.epoch, { format: 'jyear' }))
  return coordinate({ ...motion, ra: q(position.ra, 'deg'), dec: q(position.dec, 'deg'), frame: 'icrs', obstime })
}
