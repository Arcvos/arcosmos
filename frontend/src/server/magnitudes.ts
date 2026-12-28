import { createServerFn } from "@tanstack/react-start";
import { BRIGHT_SPARE, LIST_SIZE } from "#/components/apps/magnitudes/model";
import { api } from "./api";

/**
 * What the magnitudes instrument draws, for a lab's activity: the stars that look brightest in
 * the sky (GET /stars/bright, Hipparcos's, brightest first by Hp) and the stars nearest the Sun
 * (GET /stars, the nearby-stars table by distance), each answer relayed as the API gave it.
 * The nearest are asked for with one row more, the Sun's own, which the view leaves out, as
 * /nearest-stars does, and the brightest with BRIGHT_SPARE more, for the companions the eye
 * can't split from a brighter star, which count with it (Toliman, α Centauri B).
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
      client.stars.$get({ query: { sort: "distance", limit: String(LIST_SIZE + 1) } }),
    ]);
    const brightest = await brightRes.json();
    const nearest = await nearRes.json();
    return { brightest, nearest };
  });
