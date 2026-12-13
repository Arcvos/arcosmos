import { createServerFn } from "@tanstack/react-start";
import { queryOfKey, slugOf } from "#/lib/object-paths";
import { api, apiOrigin, identifierParam } from "./api";
import { isOwnSlug } from "./object-keys";
import { fetchSystem } from "./system-answer";
import type { FoundSystem, SystemAnswer } from "./system-answer";

/**
 * What the system viewer app shows for a system: the system (GET /objects/{q}/system), then
 * every published parameter set (GET /objects/{id}/solutions) for each of its planets and
 * for each star that hosts one, requested by object id in parallel. Every body is relayed as
 * the API returns it.
 */
async function viewOf(system: SystemAnswer) {
  // The page shows the calls it made, so a reader can repeat them against the API.
  const origin = apiOrigin();
  if ("error" in system) return { origin, system, solutions: [] };

  const objects = api("system").objects[":identifier"];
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
}

/** What the system viewer app shows for one query. */
export const viewSystem = createServerFn({ method: "GET" })
  .validator((query: string) => query)
  .handler(async ({ data: query }) => viewOf(await fetchSystem(query)));

/**
 * The Sun's system (GET /objects/Sun/system), relayed as the API answers it: the viewer
 * draws its planets' orbits over another system, at the same scale, when asked to.
 */
export const viewSolarSystem = createServerFn({ method: "GET" }).handler(() => fetchSystem("Sun"));

/**
 * The object a system goes by, as the viewer names it: the system itself, else its star,
 * else the object asked for.
 */
function rootOf(system: FoundSystem) {
  return system.data.system?.object ?? system.data.stars[0]?.object ?? system.metadata.target;
}

/**
 * The key a system's page goes by (/systems/trappist-1): its root's slug where the slug's
 * words give the same system back, else its root's id, as an object's page is keyed.
 */
async function systemKey(root: { id: string; canonical_name: string }) {
  const slug = slugOf(root.canonical_name);
  if (!slug) return root.id;
  const found = await fetchSystem(queryOfKey(slug));
  return "data" in found && rootOf(found).id === root.id ? slug : root.id;
}

/** The planet a query named, when it found its star's system: the one compared first. */
function planetOf(system: FoundSystem) {
  return system.metadata.found_by === "host_star" ? system.metadata.target.canonical_name : null;
}

/**
 * Where the system a query names has its page, for the app's search (/apps/system?q=), which
 * moves there. A query that names no single object gets the app's answer as viewSystem
 * gives it, to show why.
 */
export const findSystemPage = createServerFn({ method: "GET" })
  .validator((query: string) => query)
  .handler(async ({ data: query }) => {
    const system = await fetchSystem(query);
    if ("error" in system) return { kind: "problem" as const, view: await viewOf(system) };
    return {
      kind: "found" as const,
      key: await systemKey(rootOf(system)),
      planet: planetOf(system),
    };
  });

/**
 * A system's page (/systems/trappist-1): what viewSystem gives for the key's query, or where
 * the page is instead. A key that isn't the system's own (one of its planets or stars, an id
 * where the name would do) is `moved` to the key systemKey gives, with the planet it named.
 */
export const viewSystemPage = createServerFn({ method: "GET" })
  .validator((key: string) => key)
  .handler(async ({ data: key }) => {
    const query = queryOfKey(key);
    const system = await fetchSystem(query);
    if ("data" in system) {
      const root = rootOf(system);
      const own = isOwnSlug(key, root) ? key : await systemKey(root);
      if (own !== key) return { kind: "moved" as const, key: own, planet: planetOf(system) };
    }
    return { kind: "page" as const, query, view: await viewOf(system) };
  });
