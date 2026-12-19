import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, identifierParam } from "./api";
import { fetchObjectWithTypes } from "./object-keys";

/** The query locating a star sends: the smallest sphere, since only its center is read. */
export const LOCATE_QUERY = { radius: "1 ly", limit: "1" } as const;

/**
 * The query for the brightest stars: every Hipparcos star to Hp 3, about 165, in one page.
 * They are the familiar names, and among them every supergiant the diagram marks.
 */
export const BRIGHT_QUERY = { hp_mag_max: "3 mag", limit: "1000" } as const;

/**
 * What the H-R diagram's page loads on the server, each relayed as the API returns it:
 * - where the API is;
 * - the brightest stars, from GET /stars/bright, which the diagram marks where the
 *   nearby-stars table doesn't hold them;
 * - for a searched star, which row of the nearby-stars table stands for it. That is the
 *   center GET /objects/{q}/nearby resolves q to (a planet's host star), whose catalog and
 *   record name the row. For a star beyond that table, GET /objects/{q} says which object it
 *   is, so that it can be found among the brightest stars.
 * The nearby stars themselves arrive in the browser, from GET /stars/all.
 */
export const viewDiagram = createServerFn({ method: "GET" })
  .validator((input: { q?: string }) => input)
  .handler(async ({ data: { q } }) => {
    const client = api("hr");
    const brightest = async () => (await client.stars.bright.$get({ query: BRIGHT_QUERY })).json();
    if (!q) return { origin: apiOrigin(), located: null, bright: await brightest() };
    const nearby = async () =>
      (
        await client.objects[":identifier"].nearby.$get({
          param: identifierParam(q),
          query: LOCATE_QUERY,
        })
      ).json();
    const [bright, body] = await Promise.all([brightest(), nearby()]);
    const beyond = "error" in body && body.error.code === "outside_coverage";
    const object = beyond
      ? await (await client.objects[":identifier"].$get({ param: identifierParam(q) })).json()
      : null;
    return { origin: apiOrigin(), located: { q, body, object }, bright };
  });

/** The query string the app sends GET /sky/nearby for a picked star: its place, and a tiny sphere. */
export interface PointParams {
  ra: string;
  dec: string;
  distance: string;
  radius: string;
}

/**
 * A picked star's full record: GET /sky/nearby for a tiny sphere at its place, since the
 * stream the diagram draws from holds only what drawing needs. Relayed as the API returns
 * it, with the query it was asked.
 */
export const starRecord = createServerFn({ method: "GET" })
  .validator((input: { point: PointParams }) => input)
  .handler(async ({ data: { point } }) => {
    const query = { ...point, limit: "20" };
    const body = await (await api("hr").sky.nearby.$get({ query })).json();
    return { query, body };
  });

/**
 * A picked star's object and its classifications, by its object's id: what the size comparison
 * would draw it from, so its card offers that only where there's a radius.
 */
export const starObject = createServerFn({ method: "GET" })
  .validator((input: { id: string }) => input)
  .handler(async ({ data: { id } }) => fetchObjectWithTypes("hr", id));
