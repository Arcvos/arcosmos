import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, identifierParam } from "./api";

/** Stars per page: the most GET /objects/{identifier}/nearby gives in one. */
export const PAGE_SIZE = 1000;
/**
 * Pages the map loads at most: every star in the widest sphere the app offers (100 ly, about
 * 10,000 stars), with room to spare, but not the 330 pages a 100 pc sphere named in the URL
 * would take. The stars draw on the GPU (starlayer/), so the map isn't what limits this.
 */
export const MAX_PAGES = 20;

/**
 * The radius value of the "All" option: every star in the nearby-stars table, drawn from
 * GET /stars/all (allStars.ts) rather than paged.
 */
export const ALL_RADIUS = "all";

/**
 * The sphere an "All" map's first page is asked for, for its table: the widest the API takes.
 * The thousand stars nearest any center lie within about 15 pc of it.
 */
export const ALL_REACH = "100 pc";

export interface NeighborhoodQuery {
  q: string;
  /** A distance with its unit, as the API takes it (`20 ly`), or ALL_RADIUS. */
  radius: string;
  /** Only the stars the NASA Exoplanet Archive lists planets for. */
  planets: boolean;
}

/** The query string the app sends GET /objects/{identifier}/nearby, but for the cursor. */
export interface NearbyParams {
  radius: string;
  limit: string;
  has_planets?: "true";
}

/**
 * The first page of what the stellar neighborhood app shows for one query: the stars within
 * `radius` of the object (GET /objects/{q}/nearby), nearest first. The page renders with it
 * and loads the rest itself, a page at a time (nearbyPage), drawing each as it arrives. The
 * body is relayed as the API returns it.
 */
export const viewNeighborhood = createServerFn({ method: "GET" })
  .validator((input: NeighborhoodQuery) => input)
  .handler(async ({ data: { q, radius, planets } }) => {
    const query: NearbyParams = {
      radius: radius === ALL_RADIUS ? ALL_REACH : radius,
      limit: String(PAGE_SIZE),
      ...(planets && { has_planets: "true" as const }),
    };
    const first = await (
      await api("neighborhood").objects[":identifier"].nearby.$get({
        param: identifierParam(q),
        query,
      })
    ).json();
    // The page shows the calls it made, so a reader can repeat them against the API.
    return { origin: apiOrigin(), query, first };
  });

/**
 * The next page of the same search: GET /objects/{target}/nearby with the cursor the last
 * page gave, by the resolved object's id, so it continues the search the first page began.
 * Relayed as the API returns it, with the cursor it was asked for.
 */
export const nearbyPage = createServerFn({ method: "GET" })
  .validator((input: { target: string; query: NearbyParams; cursor: string }) => input)
  .handler(async ({ data: { target, query, cursor } }) => {
    const body = await (
      await api("neighborhood").objects[":identifier"].nearby.$get({
        param: identifierParam(target),
        query: { ...query, cursor },
      })
    ).json();
    return { cursor, body };
  });

/** The query locateStar sends: the smallest sphere, since only its center is read. */
export const LOCATE_QUERY = { radius: "1 ly", limit: "1" } as const;

/**
 * Where a star is, for the map to fly to it when it's searched (NeighborhoodView): the center
 * GET /objects/{q}/nearby resolves q to, the star in the nearby-stars table that stands for the
 * object (a planet's host), with its position and distance from the Sun. Its stars aren't
 * wanted, so it asks for the smallest sphere. Relayed as the API returns it.
 */
export const locateStar = createServerFn({ method: "GET" })
  .validator((input: { q: string }) => input)
  .handler(async ({ data: { q } }) => {
    const body = await (
      await api("neighborhood").objects[":identifier"].nearby.$get({
        param: identifierParam(q),
        query: LOCATE_QUERY,
      })
    ).json();
    return { body };
  });

/** The query string the app sends GET /sky/nearby: a point and a radius, as explore.ts writes them. */
export interface PointParams {
  ra: string;
  dec: string;
  distance: string;
  radius: string;
}

/**
 * A page of GET /sky/nearby: the stars around a point in space, as the map loads them around
 * where its camera settles (useExploration.ts). Relayed as the API returns it, with the query
 * it was asked, for the page's list of calls.
 */
export const starsAround = createServerFn({ method: "GET" })
  .validator((input: { point: PointParams; planets: boolean; cursor?: string }) => input)
  .handler(async ({ data: { point, planets, cursor } }) => {
    const query = {
      ...point,
      limit: String(PAGE_SIZE),
      ...(planets && { has_planets: "true" as const }),
      ...(cursor && { cursor }),
    };
    const body = await (await api("neighborhood").sky.nearby.$get({ query })).json();
    return { query, body };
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
