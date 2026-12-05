import { createServerFn } from "@tanstack/react-start";
import { keysOfPair, pairKey, pairSide, queryOfKey } from "#/lib/object-paths";
import { api, apiOrigin, identifierParam } from "./api";
import { fetchObject, isOwnSlug, objectKey } from "./object-keys";
// Its own `import type`: a value import the client build keeps for a type alone (`typeof
// fetchObject`, under verbatimModuleSyntax) brings ./api into the browser bundle.
import type { ObjectBody } from "./object-keys";

/**
 * One side of a comparison: its object (GET /objects/{q}) and, once it resolves, its SIMBAD
 * classifications by id, which the star's picture is drawn from. Every body is relayed as the
 * API returns it.
 */
async function sideOf(query: string, object: ObjectBody) {
  if ("error" in object) return { query, object, classifications: null };
  const param = identifierParam(object.data.id);
  const res = await api("sizes").objects[":identifier"].classifications.$get({ param });
  return { query, object, classifications: await res.json() };
}

/** What the size comparison shows for two queries whose objects have been asked for. */
async function comparisonOf(queries: [string, string], objects: [ObjectBody, ObjectBody]) {
  // The page shows the calls it made, so a reader can repeat them against the API.
  const origin = apiOrigin();
  const [first, second] = await Promise.all([
    sideOf(queries[0], objects[0]),
    sideOf(queries[1], objects[1]),
  ]);
  return { origin, stars: [first, second] as const };
}

/** Both queries' objects, asked for in parallel. */
async function objectsOf([a, b]: [string, string]): Promise<[ObjectBody, ObjectBody]> {
  return Promise.all([fetchObject("sizes", a), fetchObject("sizes", b)]);
}

/** What the size comparison shows for two queries: each side's object and classifications. */
export const compareSizes = createServerFn({ method: "GET" })
  .validator((queries: { a: string; b: string }) => queries)
  .handler(async ({ data: { a, b } }) => comparisonOf([a, b], await objectsOf([a, b])));

/**
 * A side's key in a comparison's address (lib/object-paths.ts), for an object its query
 * resolved to: the query's own key where it is the object's slug, else the key objectKey
 * finds.
 */
async function sideKey(key: string | null, object: { id: string; canonical_name: string }) {
  const own = key !== null && isOwnSlug(key, object) ? key : await objectKey("sizes", object);
  return pairSide(own, object.id);
}

/**
 * Where a comparison of two queries has its page (/compare/sun-vs-betelgeuse), for the app's
 * search (/apps/sizes?a=&b=), which moves there once both name one object each. Otherwise the
 * comparison as compareSizes gives it, to show why.
 */
export const findComparison = createServerFn({ method: "GET" })
  .validator((queries: { a: string; b: string }) => queries)
  .handler(async ({ data: { a, b } }) => {
    const objects = await objectsOf([a, b]);
    const [first, second] = objects;
    if ("data" in first && "data" in second) {
      const keys = await Promise.all([sideKey(null, first.data), sideKey(null, second.data)]);
      return { key: pairKey(keys[0], keys[1]) };
    }
    return { key: null, comparison: await comparisonOf([a, b], objects) };
  });

/**
 * A comparison's page (/compare/sun-vs-betelgeuse): what compareSizes gives for its two
 * sides' queries, or where the page is instead. A side that isn't its object's own key (another
 * of its names, an id where the name would do, a merged object's id) is `moved` to the key
 * the object goes by, as an object's page is. A key that isn't two sides is `invalid`.
 */
export const viewComparison = createServerFn({ method: "GET" })
  .validator((key: string) => key)
  .handler(async ({ data: key }) => {
    const keys = keysOfPair(key);
    if (!keys) return { kind: "invalid" as const };
    const queries: [string, string] = [queryOfKey(keys[0]), queryOfKey(keys[1])];
    const objects = await objectsOf(queries);
    const [first, second] = objects;
    if ("data" in first && "data" in second) {
      const own = await Promise.all([sideKey(keys[0], first.data), sideKey(keys[1], second.data)]);
      const moved = pairKey(own[0], own[1]);
      if (moved !== key) return { kind: "moved" as const, moved };
    }
    return { kind: "page" as const, keys, comparison: await comparisonOf(queries, objects) };
  });
