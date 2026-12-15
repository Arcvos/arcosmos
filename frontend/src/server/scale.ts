import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, identifierParam } from "./api";
import { fetchObject } from "./object-keys";
import { fetchSystem } from "./system-answer";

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

/** What a chain is asked for by: its bodies' names, and whose planets' orbits it draws. */
export interface ChainQuery {
  bodies: string[];
  /** The system (GET /objects/{q}/system) whose planets' orbits a scene draws, if any: "Sun". */
  orbits?: string;
}

const isName = (q: unknown): q is string =>
  typeof q === "string" && q.length > 0 && q.length <= 100;

/**
 * The scale instrument's chain: each body, in the order given, and the system whose
 * planets' orbits it draws around a body in the Sun's place, all asked for in parallel.
 */
export const viewChain = createServerFn({ method: "GET" })
  .validator((query: ChainQuery) => {
    const { bodies, orbits } = query ?? {};
    if (
      !Array.isArray(bodies) ||
      bodies.length === 0 ||
      bodies.length > MAX_CHAIN ||
      !bodies.every(isName) ||
      (orbits !== undefined && !isName(orbits))
    ) {
      throw new Error(`A chain is 1 to ${MAX_CHAIN} names, and the name of a system or none.`);
    }
    return { bodies, orbits };
  })
  .handler(async ({ data }) => {
    const [sides, orbits] = await Promise.all([
      Promise.all(data.bodies.map(sideOf)),
      data.orbits === undefined ? null : fetchSystem(data.orbits, "scale"),
    ]);
    return { origin: apiOrigin(), sides, orbits };
  });
