import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, identifierParam } from "./api";

/**
 * What the size comparison shows: each of two objects (GET /objects/{q}) and, once it
 * resolves, its SIMBAD classifications by id, which the star's picture is drawn from. The
 * two are requested in parallel. Every body is relayed as the API returns it.
 */
export const compareSizes = createServerFn({ method: "GET" })
  .validator((queries: { a: string; b: string }) => queries)
  .handler(async ({ data: { a, b } }) => {
    const objects = api("sizes").objects[":identifier"];
    const side = async (query: string) => {
      const object = await (await objects.$get({ param: identifierParam(query) })).json();
      if ("error" in object) return { query, object, classifications: null };
      const param = identifierParam(object.data.id);
      const classifications = await (await objects.classifications.$get({ param })).json();
      return { query, object, classifications };
    };
    // The page shows the calls it made, so a reader can repeat them against the API.
    const origin = apiOrigin();
    const [first, second] = await Promise.all([side(a), side(b)]);
    return { origin, stars: [first, second] as const };
  });
