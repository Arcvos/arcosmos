// The shapes the system viewer app renders, taken from what its server function returns,
// which is what the API's routes declare (AppType). Nothing here is written by hand.
import type { viewSystem } from "#/server/system";

/** A body without its error variants. */
type Ok<T> = Exclude<T, { error: unknown }>;

export type SystemResult = Awaited<ReturnType<typeof viewSystem>>;

/** GET /objects/{identifier}/system, resolved. */
export type SystemBody = Ok<SystemResult["system"]>;
export type SystemData = SystemBody["data"];
export type SystemStar = SystemData["stars"][number];
export type Planet = SystemStar["planets"][number];
export type ObjectSummary = SystemStar["object"];

/** GET /objects/{id}/solutions for one planet or host star, by its object id. */
export type SolutionsEntry = SystemResult["solutions"][number];
export type SolutionsBody = Ok<SolutionsEntry["body"]>;
export type Solution = SolutionsBody["data"][number];
