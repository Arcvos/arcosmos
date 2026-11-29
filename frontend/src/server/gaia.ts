import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, identifierParam } from "./api";

/** Stars per page: the most GET /objects/{identifier}/nearby gives in one. */
export const PAGE_SIZE = 1000;

export interface GaiaQuery {
  q: string;
  /** A distance with its unit, as the API takes it (`20 ly`). */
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
 * The stars the Gaia map draws from the API, named: those within `radius` of the object (GET
 * /objects/{q}/nearby, the Sun's, a few hundred at most), nearest first, in one page. The
 * Gaia field draws every other star. The body is relayed as the API returns it.
 */
export const viewGaia = createServerFn({ method: "GET" })
  .validator((input: GaiaQuery) => input)
  .handler(async ({ data: { q, radius, planets } }) => {
    const query: NearbyParams = {
      radius,
      limit: String(PAGE_SIZE),
      ...(planets && { has_planets: "true" as const }),
    };
    const first = await (
      await api("gaia").objects[":identifier"].nearby.$get({
        param: identifierParam(q),
        query,
      })
    ).json();
    // The page shows the calls it made, so a reader can repeat them against the API.
    return { origin: apiOrigin(), query, first };
  });

/** The query locateStar sends: the smallest sphere, since only its center is read. */
export const LOCATE_QUERY = { radius: "1 ly", limit: "1" } as const;

/**
 * Where a star is, for the map to fly to it when it's searched (GaiaView): the center
 * GET /objects/{q}/nearby resolves q to, the star in the nearby-stars table that stands for the
 * object (a planet's host), with its position and distance from the Sun. Its stars aren't
 * wanted, so it asks for the smallest sphere. Relayed as the API returns it.
 */
export const locateStar = createServerFn({ method: "GET" })
  .validator((input: { q: string }) => input)
  .handler(async ({ data: { q } }) => {
    const body = await (
      await api("gaia").objects[":identifier"].nearby.$get({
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
    const body = await (await api("gaia").sky.nearby.$get({ query })).json();
    return { query, body };
  });

/** GET /objects/{from}/distance/{to}: the distance between two stars, by object id. */
export const measureDistance = createServerFn({ method: "GET" })
  .validator((input: { from: string; to: string }) => input)
  .handler(async ({ data: { from, to } }) => {
    const res = await api("gaia").objects[":identifier"].distance[":other"].$get({
      param: { ...identifierParam(from), other: encodeURIComponent(to) },
    });
    return { origin: apiOrigin(), body: await res.json() };
  });

/**
 * GET /objects/{identifier} for a Gaia field star picked on the map, by its designation
 * (`Gaia DR3 <source_id>`): its name and type where the API knows it, else a 404. Relayed as
 * the API returns it.
 */
export const objectByDesignation = createServerFn({ method: "GET" })
  .validator((input: { designation: string }) => input)
  .handler(async ({ data: { designation } }) => {
    const res = await api("gaia").objects[":identifier"].$get({
      param: identifierParam(designation),
    });
    return { body: await res.json() };
  });
