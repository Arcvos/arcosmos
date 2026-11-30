// The constellation viewer's server functions (/apps/constellations). Each relays the API's
// body as it is returned: `{ data, metadata }`, or `{ error }` (check `'error' in body`).
import { createServerFn } from "@tanstack/react-start";
import { FIGURES } from "#/components/apps/constellations/figures";
import { api, apiOrigin, identifierParam } from "./api";

/**
 * A constellation's stars, by its key: one POST /objects/resolve with the figure's
 * designations, which returns each star's object and position in the order sent.
 */
export const viewConstellation = createServerFn({ method: "GET" })
  .validator((key: string) => {
    if (!FIGURES.some((f) => f.key === key)) throw new Error("Unknown constellation.");
    return key;
  })
  .handler(async ({ data: key }) => {
    const figure = FIGURES.find((f) => f.key === key)!;
    const identifiers = figure.stars.map((s) => s.id);
    const res = await api("constellations").objects.resolve.$post({ json: { identifiers } });
    // The page shows the calls it made, so a reader can repeat them against the API.
    return { origin: apiOrigin(), key, identifiers, body: await res.json() };
  });

/** GET /objects/{id} for a picked star, by the object id its constellation's resolve gave. */
export const constellationStar = createServerFn({ method: "GET" })
  .validator((id: string) => {
    if (typeof id !== "string" || id.length === 0 || id.length > 200) {
      throw new Error("Expected an object id.");
    }
    return id;
  })
  .handler(async ({ data: id }) => {
    const res = await api("constellations").objects[":identifier"].$get({
      param: identifierParam(id),
    });
    return res.json();
  });
