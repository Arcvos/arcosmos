// The shapes the stellar neighborhood app renders, taken from what its server functions
// return, which is what the API's routes declare (AppType). Nothing here is written by hand.
import type { measureDistance, nearbyPage, viewNeighborhood } from "#/server/neighborhood";

/** A body without its error variants. */
type Ok<T> = Exclude<T, { error: unknown }>;

export type NeighborhoodResult = Awaited<ReturnType<typeof viewNeighborhood>>;

/** GET /objects/{identifier}/nearby, resolved. */
export type NearbyBody = Ok<NeighborhoodResult["first"]>;
export type NearbyStar = NearbyBody["data"][number];
export type NearbyCenter = NearbyBody["metadata"]["center"];
/** Any error body the nearby route can return. */
export type NearbyError = Extract<NeighborhoodResult["first"], { error: unknown }>;

/** A later page: its cursor, and its body, which may be an error (a rate limit, say). */
export type MorePage = Awaited<ReturnType<typeof nearbyPage>>;

export type DistanceResult = Awaited<ReturnType<typeof measureDistance>>;
export type DistanceBody = Ok<DistanceResult["body"]>;
