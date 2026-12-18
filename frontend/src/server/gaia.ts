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
 * The query for the sky's brightest stars: every Hipparcos star to Hp 3, about 165, in one
 * page. Gaia lacks nearly every star brighter than Hp 2 and many fainter, so the map draws
 * all of them from Hipparcos (bright.ts).
 */
export const BRIGHT_QUERY = { hp_mag_max: "3 mag", limit: "1000" } as const;

/**
 * The stars the Gaia map draws from the API, each body relayed as the API returns it:
 * - `first`: those within `radius` of the object (GET /objects/{q}/nearby, the Sun's, a few
 *   hundred at most), nearest first, in one page, named;
 * - `bright`: the sky's brightest stars (GET /stars/bright), many of which Gaia couldn't
 *   measure. Loaded with the page, so the field leaves out its own copies of them from the
 *   first node it draws.
 * The Gaia field draws every other star.
 */
export const viewGaia = createServerFn({ method: "GET" })
  .validator((input: GaiaQuery) => input)
  .handler(async ({ data: { q, radius, planets } }) => {
    const client = api("gaia");
    const query: NearbyParams = {
      radius,
      limit: String(PAGE_SIZE),
      ...(planets && { has_planets: "true" as const }),
    };
    const nearby = async () =>
      (
        await client.objects[":identifier"].nearby.$get({ param: identifierParam(q), query })
      ).json();
    const brightest = async () => (await client.stars.bright.$get({ query: BRIGHT_QUERY })).json();
    const [first, bright] = await Promise.all([nearby(), brightest()]);
    // The page shows the calls it made, so a reader can repeat them against the API.
    return { origin: apiOrigin(), query, first, bright };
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
 * GET /catalogs/{id}/records/{key} for a Gaia source: every column of its row, as the Gaia
 * field's octree was built from, so the app can work out where the octree placed a star
 * searched for by name (field/place.ts). Relayed as the API returns it.
 */
export const gaiaRecord = createServerFn({ method: "GET" })
  .validator((input: { catalog: "gaia-dr3" | "gaia-dr4"; sourceId: string }) => input)
  .handler(async ({ data: { catalog, sourceId } }) => {
    const res = await api("gaia").catalogs[":id"].records[":key"].$get({
      param: { id: catalog, key: encodeURIComponent(sourceId) },
    });
    return { body: await res.json() };
  });

/**
 * GET /objects/{identifier}: for a Gaia field star picked on the map, by its designation
 * (`Gaia DR3 <source_id>`), its name and type where the API knows it, else a 404; for a star
 * searched for beyond the nearby-stars catalogs, by what was typed, the object with its Gaia
 * designations. Relayed as the API returns it.
 */
export const objectByDesignation = createServerFn({ method: "GET" })
  .validator((input: { designation: string }) => input)
  .handler(async ({ data: { designation } }) => {
    const res = await api("gaia").objects[":identifier"].$get({
      param: identifierParam(designation),
    });
    return { body: await res.json() };
  });

/**
 * What a picked star's close-up draws its portrait from, and the star beside the Sun each of
 * the two: GET /objects/{id} and its
 * GET /objects/{id}/classifications, requested together by the object's id. Each body is
 * relayed as the API returns it.
 */
export const starCloseUp = createServerFn({ method: "GET" })
  .validator((input: { id: string }) => input)
  .handler(async ({ data: { id } }) => {
    const objects = api("gaia").objects[":identifier"];
    const param = identifierParam(id);
    // Awaited one by one inside: each response is a union of one type per status.
    const [object, classifications] = await Promise.all([
      (async () => (await objects.$get({ param })).json())(),
      (async () => (await objects.classifications.$get({ param })).json())(),
    ]);
    return { object, classifications };
  });
