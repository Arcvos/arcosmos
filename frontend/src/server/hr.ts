import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, identifierParam } from "./api";

/** The query locating a star sends: the smallest sphere, since only its center is read. */
export const LOCATE_QUERY = { radius: "1 ly", limit: "1" } as const;

/**
 * What the H-R diagram's page loads on the server: where the API is, and, for a searched
 * star, which row of the nearby-stars table stands for it. That is the center GET
 * /objects/{q}/nearby resolves q to (a planet's host star), whose catalog and record name
 * the row. The stars themselves arrive in the browser, from GET /stars/all. Relayed as the
 * API returns it.
 */
export const viewDiagram = createServerFn({ method: "GET" })
  .validator((input: { q?: string }) => input)
  .handler(async ({ data: { q } }) => {
    if (!q) return { origin: apiOrigin(), located: null };
    const body = await (
      await api("hr").objects[":identifier"].nearby.$get({
        param: identifierParam(q),
        query: LOCATE_QUERY,
      })
    ).json();
    return { origin: apiOrigin(), located: { q, body } };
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
