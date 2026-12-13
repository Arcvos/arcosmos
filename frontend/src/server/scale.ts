import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, identifierParam } from "./api";
import { fetchObject } from "./object-keys";

/** The most bodies a chain holds: the shader draws each of them on every pixel. */
export const MAX_CHAIN = 6;

/**
 * One body of the chain: its object (GET /objects/{q}) and, once it resolves, its SIMBAD
 * classifications by id, which a star's picture is drawn from, as the size comparison asks
 * for them. Both relayed as the API returns them.
 */
async function sideOf(query: string) {
  const object = await fetchObject("scale", query);
  if ("error" in object) return { query, object, classifications: null };
  const param = identifierParam(object.data.id);
  const res = await api("scale").objects[":identifier"].classifications.$get({ param });
  return { query, object, classifications: await res.json() };
}

/** The scale instrument's chain: each query's body, in the order given, asked for in parallel. */
export const viewChain = createServerFn({ method: "GET" })
  .validator((queries: string[]) => {
    if (
      !Array.isArray(queries) ||
      queries.length === 0 ||
      queries.length > MAX_CHAIN ||
      !queries.every((q) => typeof q === "string" && q.length > 0 && q.length <= 100)
    ) {
      throw new Error(`A chain is 1 to ${MAX_CHAIN} names.`);
    }
    return queries;
  })
  .handler(async ({ data }) => ({
    origin: apiOrigin(),
    sides: await Promise.all(data.map(sideOf)),
  }));
