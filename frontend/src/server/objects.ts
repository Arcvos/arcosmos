import { createServerFn } from "@tanstack/react-start";
import { isObjectId, queryOfKey, sectionOf, slugOf, type ObjectPath } from "#/lib/object-paths";
import { api, apiOrigin, identifierParam } from "./api";

/** SIMBAD hierarchy links per page, for the object lookup app. */
export const HIERARCHY_PAGE = 50;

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
async function fetchObject(query: string) {
  const res = await api("lookup").objects[":identifier"].$get({ param: identifierParam(query) });
  return res.json();
}

/**
 * A resolved object's classifications and the first page of its SIMBAD hierarchy in each
 * direction. They're requested by its id, so they describe the same object even when the
 * query could name others.
 */
async function relatedOf(id: string) {
  const objects = api("lookup").objects[":identifier"];
  const param = identifierParam(id);
  const page = { limit: String(HIERARCHY_PAGE) };
  // Awaited one by one inside: `.then(res => res.json())` doesn't type-check, as each
  // response is a union of one type per status.
  const [classifications, members, parents] = await Promise.all([
    (async () => (await objects.classifications.$get({ param })).json())(),
    (async () => (await objects.members.$get({ param, query: page })).json())(),
    (async () => (await objects.parents.$get({ param, query: page })).json())(),
  ]);
  return { classifications, members, parents };
}

/**
 * What the object lookup app shows for one query, in one round trip: the object, and once
 * it resolves, its classifications and hierarchy (relatedOf). Every body is relayed as the
 * API returns it.
 */
export const lookupObject = createServerFn({ method: "GET" })
  .validator((query: string) => query)
  .handler(async ({ data: query }) => {
    const object = await fetchObject(query);
    // The page shows the calls it made, so a reader can repeat them against the API.
    const origin = apiOrigin();
    if ("error" in object) return { origin, object, related: null };
    return { origin, object, related: await relatedOf(object.data.id) };
  });

/**
 * The page an object is known by (lib/object-paths.ts): its name's slug when the slug's words
 * resolve back to the object, else its id. That costs one request, which the page's own
 * request for the slug then finds in the API's response cache.
 */
async function verifiedPath(object: {
  id: string;
  canonical_name: string;
  object_type: string | null;
}): Promise<ObjectPath> {
  const section = sectionOf(object.object_type);
  const slug = slugOf(object.canonical_name);
  if (!slug) return { section, key: object.id };
  const found = await fetchObject(queryOfKey(slug));
  return "data" in found && found.data.id === object.id
    ? { section, key: slug }
    : { section, key: object.id };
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
    if ("error" in object) return { moved: null, origin, query, object, related: null };

    const home = sectionOf(object.data.object_type);
    // A key that is the object's own slug resolved to it, so it's checked already.
    const path =
      !isObjectId(key) && slugOf(object.data.canonical_name) === key
        ? { section: home, key }
        : await verifiedPath(object.data);
    if (path.section !== section || path.key !== key) return { moved: path };
    return { moved: null, origin, query, object, related: await relatedOf(object.data.id) };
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
