import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin } from "./api";

/** hc doesn't encode path parameters, and identifiers can hold '/', '#' or '?'. */
function identifierParam(identifier: string) {
  return { identifier: encodeURIComponent(identifier) };
}

/** SIMBAD hierarchy links per page, for the object lookup app. */
export const HIERARCHY_PAGE = 50;

/**
 * GET /api/v1/objects/:identifier for a name, designation or object id, relayed as the
 * API returns it: `{ data, metadata }`, or `{ error }` (check `'error' in result`).
 */
export const getObject = createServerFn({ method: "GET" })
  .validator((identifier: string) => identifier)
  .handler(async ({ data: identifier }) => {
    const res = await api().objects[":identifier"].$get({ param: identifierParam(identifier) });
    return res.json();
  });

/**
 * What the object lookup app shows for one query, in one round trip: the object, and once
 * it resolves, its classifications and the first page of its SIMBAD hierarchy in each
 * direction. Those are requested by the resolved id, so they describe the same object even
 * when the query could name others. Every body is relayed as the API returns it.
 */
export const lookupObject = createServerFn({ method: "GET" })
  .validator((query: string) => query)
  .handler(async ({ data: query }) => {
    const objects = api().objects[":identifier"];
    const object = await (await objects.$get({ param: identifierParam(query) })).json();
    // The page shows the calls it made, so a reader can repeat them against the API.
    const origin = apiOrigin();
    if ("error" in object) return { origin, object, related: null };

    const param = identifierParam(object.data.id);
    const page = { limit: String(HIERARCHY_PAGE) };
    // Awaited one by one inside: `.then(res => res.json())` doesn't type-check, as each
    // response is a union of one type per status.
    const [classifications, members, parents] = await Promise.all([
      (async () => (await objects.classifications.$get({ param })).json())(),
      (async () => (await objects.members.$get({ param, query: page })).json())(),
      (async () => (await objects.parents.$get({ param, query: page })).json())(),
    ]);
    return { origin, object, related: { classifications, members, parents } };
  });

/** A further page of an object's SIMBAD hierarchy, members or parents, by its cursor. */
export const listHierarchy = createServerFn({ method: "GET" })
  .validator((input: { id: string; direction: "members" | "parents"; cursor: string }) => input)
  .handler(async ({ data: { id, direction, cursor } }) => {
    const objects = api().objects[":identifier"];
    const args = { param: identifierParam(id), query: { limit: String(HIERARCHY_PAGE), cursor } };
    const res =
      direction === "members" ? await objects.members.$get(args) : await objects.parents.$get(args);
    return res.json();
  });
