// The shapes the Gaia app renders, taken from what its server functions
// return, which is what the API's routes declare (AppType). Nothing here is written by hand.
import type {
  gaiaRecord,
  measureDistance,
  objectByDesignation,
  starCloseUp,
  viewGaia,
} from "#/server/gaia";

/** A body without its error variants. */
type Ok<T> = Exclude<T, { error: unknown }>;

export type GaiaResult = Awaited<ReturnType<typeof viewGaia>>;

/** GET /objects/{identifier}/nearby, resolved. */
export type NearbyBody = Ok<GaiaResult["first"]>;
export type NearbyStar = NearbyBody["data"][number];
export type NearbyCenter = NearbyBody["metadata"]["center"];
/** Any error body the nearby route can return. */
export type NearbyError = Extract<GaiaResult["first"], { error: unknown }>;

export type DistanceResult = Awaited<ReturnType<typeof measureDistance>>;
export type DistanceBody = Ok<DistanceResult["body"]>;

/** GET /objects/{identifier} for a picked field star's designation, as the API returns it. */
export type DesignationResult = Awaited<ReturnType<typeof objectByDesignation>>;
export type ObjectBody = Ok<DesignationResult["body"]>;

/** GET /objects/{id}/classifications for a picked star, or its error. */
export type ClassificationsBody = Awaited<ReturnType<typeof starCloseUp>>["classifications"];

/** GET /catalogs/{id}/records/{key} for a Gaia source searched for, as the API returns it. */
export type GaiaRecordResult = Awaited<ReturnType<typeof gaiaRecord>>;
export type GaiaRecordBody = Ok<GaiaRecordResult["body"]>;

/** GET /stars/bright: the sky's brightest stars, from Hipparcos. */
export type BrightBody = Ok<GaiaResult["bright"]>;
export type BrightStar = BrightBody["data"][number];
