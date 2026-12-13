// @arcosmos/astronomy: units and quantities with uncertainties, angles, directions on the sky
// in Astropy's frames with their space motion, and times in Astropy's scales, built on
// @arcosmos/erfa. No key, no network: it runs the same in a browser, Node, Deno, Bun or a Worker.
export { type AngleUnit, type FormatAngleOptions, formatAngle, parseAngle } from './angles.ts'
export * from './constants.ts'
export { distanceFromParallax, distanceModulus, distanceModulusPc, parallaxDistancePc } from './distance.ts'
export type { Mat3, Vec3 } from '@arcosmos/erfa'
export {
  type AngleInput, type Equinox, FRAME_COMPONENTS, FRAME_PROPER_MOTIONS, type FrameName, type MotionInput, SkyCoord,
  type SkyCoordInput, type SkyCoordStyle, type StarAt, frameRotation, moveStar, skyCoord,
} from './coordinates.ts'
export {
  HABITABLE_ZONE_LIMITS, type HabitableZone, type HabitableZoneFlux, type HabitableZoneLimit, type HabitableZoneOptions,
  type HabitableZonePlace, KOPPARAPU_2014, type RunawayGreenhouseMass, habitableZone, habitableZoneFlux, habitableZonePlace,
} from './habitable-zone.ts'
export { QuantityParseError, TimeParseError, UncertaintyError, UnitConversionError, UnitParseError } from './errors.ts'
export {
  COMPOUND_KINDS, type ConvertibleKind, type KindOf, LOG_KINDS, type SymbolOf, type TargetKind, type UnitTarget, type UnitText,
} from './kinds.ts'
export { parseUnit, unit } from './parse-unit.ts'
export {
  type AsymmetricUncertainty, type EllipseUncertainty, type EllipseUncertaintyJSON, type KindOfQuantity, type Limit,
  type MeasurementLike, type PercentileUncertainty, Quantity, type QuantityJSON,
  type QuantityOptions, type SymmetricUncertainty, type SymmetrizeRule, type Uncertainty, type UncertaintyJSON,
  fromMeasurement, parseQuantity, q,
} from './quantity.ts'
export { roundToSignificant, roundToUncertainty } from './rounding.ts'
export { Time, type TimeFormat, type TimeInput, type TimeOptions, type TimeScale, time } from './time.ts'
export {
  BASE_UNITS, DEFINITIONS, DIMENSIONLESS, type Kind, type KnownKind, type LinearKind, type LogPart, PREFIXES, Unit,
} from './units.ts'
