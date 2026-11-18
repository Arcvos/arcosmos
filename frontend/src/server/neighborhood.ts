import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, identifierParam } from "./api";

/** Stars per page: the most GET /objects/{identifier}/nearby gives in one. */
export const PAGE_SIZE = 1000;
/** Pages the map draws at most, so a wide sphere costs a visitor three requests, not ten. */
export const MAX_PAGES = 3;

export interface NeighborhoodQuery {
  q: string;
  /** A distance with its unit, as the API takes it: `20 ly`. */
  radius: string;
  /** Only the stars the NASA Exoplanet Archive lists planets for. */
  planets: boolean;
}

/**
 * What the stellar neighborhood app shows for one query: the stars within `radius` of the
 * object (GET /objects/{q}/nearby), nearest first, up to MAX_PAGES pages. Later pages are
 * requested by the resolved object's id, so they continue the same search. Every body is
 * relayed as the API returns it.
 */
export const viewNeighborhood = createServerFn({ method: "GET" })
  .validator((input: NeighborhoodQuery) => input)
  .handler(async ({ data: { q, radius, planets } }) => {
    const objects = api("neighborhood").objects[":identifier"];
    const query = {
      radius,
      limit: String(PAGE_SIZE),
      ...(planets && { has_planets: "true" as const }),
    };
    const first = await (await objects.nearby.$get({ param: identifierParam(q), query })).json();
    // The page shows the calls it made, so a reader can repeat them against the API.
    const origin = apiOrigin();
    if ("error" in first) return { origin, query, first, more: [] };

    const param = identifierParam(first.metadata.target.id);
    const more = [];
    let cursor = first.metadata.page.next_cursor;
    while (cursor && more.length < MAX_PAGES - 1) {
      const page = await (await objects.nearby.$get({ param, query: { ...query, cursor } })).json();
      more.push({ cursor, body: page });
      cursor = "error" in page ? null : page.metadata.page.next_cursor;
    }
    return { origin, query, first, more };
  });

/** GET /objects/{from}/distance/{to}: the distance between two stars, by object id. */
export const measureDistance = createServerFn({ method: "GET" })
  .validator((input: { from: string; to: string }) => input)
  .handler(async ({ data: { from, to } }) => {
    const res = await api("neighborhood").objects[":identifier"].distance[":other"].$get({
      param: { ...identifierParam(from), other: encodeURIComponent(to) },
    });
    return { origin: apiOrigin(), body: await res.json() };
  });
