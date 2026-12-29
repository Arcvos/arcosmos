import { createServerFn } from "@tanstack/react-start";
import { BRIGHT_SPARE, LIST_SIZE, NEAR_SPARE } from "#/components/apps/magnitudes/model";
import { api } from "./api";

/**
 * What the magnitudes instrument draws, for a lab's activity: the stars that look brightest in
 * the sky (GET /stars/bright, Hipparcos's, brightest first by Hp) and the stars nearest the Sun
 * (GET /stars, the nearby-stars table by distance), each answer relayed as the API gave it.
 * Each is asked for with rows to spare, since the view leaves some out (starsOf): in both lists
 * the companions the eye can't split from a brighter star, which count with it (Toliman, Sirius
 * B), and of the nearest the Sun's own row and the brown dwarfs.
 *
 * Asked for once per page, with what the address's `q` names (empty when it names nothing).
 * Nothing it names changes the stars yet.
 */
export const viewMagnitudes = createServerFn({ method: "GET" })
  .validator((q: string) => (typeof q === "string" ? q.slice(0, 100) : ""))
  .handler(async () => {
    const client = api("magnitudes");
    const [brightRes, nearRes] = await Promise.all([
      client.stars.bright.$get({ query: { limit: String(LIST_SIZE + BRIGHT_SPARE) } }),
      client.stars.$get({ query: { sort: "distance", limit: String(LIST_SIZE + NEAR_SPARE) } }),
    ]);
    const brightest = await brightRes.json();
    const nearest = await nearRes.json();
    return { brightest, nearest };
  });
