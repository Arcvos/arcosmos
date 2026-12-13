import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, identifierParam } from "./api";

/**
 * What the habitable zone chart's page loads on the server, each relayed as the API returns
 * it:
 * - where the API is;
 * - the Sun's system (GET /objects/Sun/system), whose planets the chart marks for
 *   comparison, at the starlight the Sun's nominal luminosity gives each orbit;
 * - for a search, its system (GET /objects/{q}/system): a planet is picked, and a star's
 *   planets ringed. A planet finds its star's system, so one call serves both.
 * The planets themselves arrive in the browser, from GET /exoplanets/all.
 */
export const viewChart = createServerFn({ method: "GET" })
  .validator((input: { q?: string }) => input)
  .handler(async ({ data: { q } }) => {
    const systems = api("habitable-zone").objects[":identifier"].system;
    const systemOf = async (query: string) =>
      (await systems.$get({ param: identifierParam(query) })).json();
    const [sun, found] = await Promise.all([systemOf("Sun"), q ? systemOf(q) : null]);
    return { origin: apiOrigin(), sun, searched: q && found ? { q, body: found } : null };
  });

/**
 * A picked planet's papers: the planet (GET /objects/{id}) and its star (GET
 * /objects/{host}), whose measurements name the paper each of the archive's values came
 * from. The stream the chart draws from holds only the values.
 */
export const planetPapers = createServerFn({ method: "GET" })
  .validator((input: { planet: string; host: string | null }) => input)
  .handler(async ({ data: { planet, host } }) => {
    const objects = api("habitable-zone").objects[":identifier"];
    const objectOf = async (id: string) =>
      (await objects.$get({ param: identifierParam(id) })).json();
    const [planetBody, hostBody] = await Promise.all([
      objectOf(planet),
      host ? objectOf(host) : null,
    ]);
    return { planet: planetBody, host: hostBody };
  });
