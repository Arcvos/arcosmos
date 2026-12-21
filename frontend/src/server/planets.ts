import { createServerFn } from "@tanstack/react-start";
import { readPlanets } from "#/components/apps/hz/planets";
import { selectPlanets } from "#/components/apps/planets/data";
import { api, apiOrigin } from "./api";

/**
 * What the planets instrument draws, for a lab's activity: every planet in the NASA Exoplanet
 * Archive with a measured mass and a measured radius, from GET /exoplanets/all (an Arrow
 * stream of every planet, about 2.4 MB), read here and sent as plain columns of those
 * planets alone, with how many of the rest are left out and why. Asked for once per page,
 * with what the address's `q` names, which the instrument doesn't use yet.
 */
export const viewPlanets = createServerFn({ method: "GET" })
  .validator((q: string) => (typeof q === "string" ? q.slice(0, 100) : ""))
  .handler(async () => {
    const origin = apiOrigin();
    let res: Response;
    try {
      res = await api("planets").exoplanets.all.$get();
    } catch (err) {
      console.error("Could not load every planet:", err);
      return { origin, error: "The lab couldn't reach the Arcosmos API." };
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return { origin, error: body?.error?.message ?? `The API answered ${res.status}.` };
    }
    try {
      const planets = await readPlanets(new Uint8Array(await res.arrayBuffer()));
      return { origin, error: null, ...selectPlanets(planets) };
    } catch (err) {
      console.error("Could not read every planet:", err);
      return { origin, error: "The lab couldn't read the planets the API sent." };
    }
  });
