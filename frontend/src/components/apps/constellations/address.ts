import { siteUrl } from "#/lib/site";
import { FIGURES } from "./figures";

/**
 * A constellation's canonical address: the app's own page for the one the carousel opens on,
 * else the app showing it. A picked star only opens a card, so it isn't part of it.
 */
export function constellationUrl(key: string) {
  return siteUrl("/apps/constellations", { c: key === FIGURES[0].key ? undefined : key });
}
