// A nearby star as the API gives it: GET /objects/{identifier}/nearby and GET /sky/nearby
// return the same rows. Taken from what a server function returns, which is what the API's
// routes declare (AppType). Nothing here is written by hand.
import type { listNearby } from "#/server/objects";

/** A body without its error variants. */
type Ok<T> = Exclude<T, { error: unknown }>;

export type NearbyResult = Awaited<ReturnType<typeof listNearby>>;

/** GET /objects/{identifier}/nearby, resolved. */
export type NearbyBody = Ok<NearbyResult>;
export type NearbyStar = NearbyBody["data"][number];
export type NearbyCenter = NearbyBody["metadata"]["center"];
/** Any error body the nearby route can return. */
export type NearbyError = Extract<NearbyResult, { error: unknown }>;
