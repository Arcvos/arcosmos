import { createServerFn } from "@tanstack/react-start";
import { mayBeNearby } from "#/components/apps/nearby/reach";
import { queryOfKey, sectionOf, type ObjectPath } from "#/lib/object-paths";
import { api, apiOrigin, identifierParam } from "./api";
import { fetchObject as fetchAs, isOwnSlug, objectKey, type ObjectBody } from "./object-keys";

/** SIMBAD hierarchy links per page, for the object lookup app. */
export const HIERARCHY_PAGE = 50;

/** The stars around a star that its page lists: how far out, and how many it opens with. */
export const NEARBY_QUERY = { radius: "20 ly", limit: "10" } as const;

/** How many more of them each further page brings. */
const NEARBY_PAGE = 50;

/**
 * GET /api/v1/objects/:identifier for a name, designation or object id, relayed as the
 * API returns it: `{ data, metadata }`, or `{ error }` (check `'error' in result`).
 */
export const getObject = createServerFn({ method: "GET" })
  .validator((identifier: string) => identifier)
  .handler(async ({ data: identifier }) => {
    const res = await api("lookup").objects[":identifier"].$get({
      param: identifierParam(identifier),
    });
    return res.json();
  });

/** GET /objects/{query}, as the API answers it, for the object lookup's pages. */
function fetchObject(query: string) {
  return fetchAs("lookup", query);
}

/**
 * A resolved object's classifications, the first page of its SIMBAD hierarchy in each
 * direction, and the stars nearest it, where the nearby-stars table may hold it (null where
 * it can't). They're requested by its id, so they describe the same object even when the
 * query could name others.
 */
async function relatedOf(object: Extract<ObjectBody, { data: unknown }>["data"]) {
  const objects = api("lookup").objects[":identifier"];
  const param = identifierParam(object.id);
  const page = { limit: String(HIERARCHY_PAGE) };
  // Awaited one by one inside: `.then(res => res.json())` doesn't type-check, as each
  // response is a union of one type per status.
  const [classifications, members, parents, nearby] = await Promise.all([
    (async () => (await objects.classifications.$get({ param })).json())(),
    (async () => (await objects.members.$get({ param, query: page })).json())(),
    (async () => (await objects.parents.$get({ param, query: page })).json())(),
    (async () =>
      mayBeNearby(object)
        ? (await objects.nearby.$get({ param, query: NEARBY_QUERY })).json()
        : null)(),
  ]);
  return { classifications, members, parents, nearby };
}

/**
 * What the object lookup app shows for one query, in one round trip: the object, and once
 * it resolves, its classifications, hierarchy and nearest stars (relatedOf). Every body is
 * relayed as the API returns it.
 */
export const lookupObject = createServerFn({ method: "GET" })
  .validator((query: string) => query)
  .handler(async ({ data: query }) => {
    const object = await fetchObject(query);
    // The page shows the calls it made, so a reader can repeat them against the API.
    const origin = apiOrigin();
    if ("error" in object) return { origin, object, related: null };
    return { origin, object, related: await relatedOf(object.data) };
  });

/** The page an object is known by (lib/object-paths.ts): its type's section, and its key. */
async function verifiedPath(object: {
  id: string;
  canonical_name: string;
  object_type: string | null;
}): Promise<ObjectPath> {
  return { section: sectionOf(object.object_type), key: await objectKey("lookup", object) };
}

/**
 * Where the object a query names has its page, for the lookup app's search (/apps/lookup?q=),
 * which moves there. A query that names no single object gets the app's answer as
 * lookupObject gives it, to show why.
 */
export const findObjectPage = createServerFn({ method: "GET" })
  .validator((query: string) => query)
  .handler(async ({ data: query }) => {
    const object = await fetchObject(query);
    if ("error" in object) return { path: null, origin: apiOrigin(), object, related: null };
    return { path: await verifiedPath(object.data) };
  });

/**
 * An object's page (/stars/betelgeuse): what lookupObject gives for the key's query, or
 * where the page is instead. A key that isn't the object's own (another of its names, an id
 * where the name would do, the wrong section, a merged object's id) is `moved` to the page
 * verifiedPath gives.
 */
export const viewObjectPage = createServerFn({ method: "GET" })
  .validator((path: ObjectPath) => path)
  .handler(async ({ data: { section, key } }) => {
    const query = queryOfKey(key);
    const object = await fetchObject(query);
    const origin = apiOrigin();
    if ("error" in object) return { moved: null, origin, query, object, related: null, key: null };

    const home = sectionOf(object.data.object_type);
    // A key that is the object's own slug resolved to it, so it's checked already.
    const path = isOwnSlug(key, object.data)
      ? { section: home, key }
      : await verifiedPath(object.data);
    if (path.section !== section || path.key !== key) return { moved: path };
    // The page's own key, checked to resolve back to the object, for links that name it.
    return { moved: null, origin, query, object, related: await relatedOf(object.data), key };
  });

/** A further page of an object's SIMBAD hierarchy, members or parents, by its cursor. */
export const listHierarchy = createServerFn({ method: "GET" })
  .validator((input: { id: string; direction: "members" | "parents"; cursor: string }) => input)
  .handler(async ({ data: { id, direction, cursor } }) => {
    const objects = api("lookup").objects[":identifier"];
    const args = { param: identifierParam(id), query: { limit: String(HIERARCHY_PAGE), cursor } };
    const res =
      direction === "members" ? await objects.members.$get(args) : await objects.parents.$get(args);
    return res.json();
  });

/** A further page of the stars around a star, nearest first, by its cursor. */
export const listNearby = createServerFn({ method: "GET" })
  .validator((input: { id: string; cursor: string }) => input)
  .handler(async ({ data: { id, cursor } }) => {
    const res = await api("lookup").objects[":identifier"].nearby.$get({
      param: identifierParam(id),
      query: { ...NEARBY_QUERY, limit: String(NEARBY_PAGE), cursor },
    });
    return res.json();
  });
