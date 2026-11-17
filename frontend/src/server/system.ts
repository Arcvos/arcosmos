import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, identifierParam } from "./api";

/**
 * What the system viewer app shows for one query: the system (GET /objects/{q}/system),
 * then every published parameter set (GET /objects/{id}/solutions) for each of its planets
 * and for each star that hosts one, requested by object id in parallel. Every body is
 * relayed as the API returns it.
 */
export const viewSystem = createServerFn({ method: "GET" })
  .validator((query: string) => query)
  .handler(async ({ data: query }) => {
    const objects = api("system").objects[":identifier"];
    const system = await (await objects.system.$get({ param: identifierParam(query) })).json();
    // The page shows the calls it made, so a reader can repeat them against the API.
    const origin = apiOrigin();
    if ("error" in system) return { origin, system, solutions: [] };

    const { stars, system_planets: systemPlanets, system: root } = system.data;
    // Only planets and their hosts have parameter sets: the archive lists nothing else.
    const bodies = [
      ...stars.flatMap((s) => (s.planets.length > 0 ? [s.object, ...s.planets] : [])),
      ...(root && systemPlanets.length > 0 ? [root.object, ...systemPlanets] : []),
    ];
    const solutions = await Promise.all(
      bodies.map(async ({ id }) => ({
        id,
        body: await (await objects.solutions.$get({ param: identifierParam(id) })).json(),
      })),
    );
    return { origin, system, solutions };
  });
