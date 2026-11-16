// The shapes the object lookup app renders, taken from what its server functions return,
// which is what the API's routes declare (AppType). Nothing here is written by hand.
import type { listHierarchy, lookupObject } from "#/server/objects";

/** A body without its error variants. */
type Ok<T> = Exclude<T, { error: unknown }>;

export type Lookup = Awaited<ReturnType<typeof lookupObject>>;

/** GET /objects/{identifier}, resolved. */
export type ObjectBody = Ok<Lookup["object"]>;
export type ObjectData = ObjectBody["data"];
/** Any error body the object route can return. */
export type ObjectError = Extract<Lookup["object"], { error: unknown }>;

export type Related = NonNullable<Lookup["related"]>;
export type ClassificationsBody = Ok<Related["classifications"]>;
export type Classification = ClassificationsBody["data"][number];

export type HierarchyBody = Ok<Awaited<ReturnType<typeof listHierarchy>>>;
export type HierarchyLink = HierarchyBody["data"][number];
export type HierarchyDirection = "members" | "parents";
