import { siteUrl } from "#/lib/site";

/**
 * A constellation's canonical address, its own page (/constellations/orion). A picked star
 * only opens a card, so it isn't part of it.
 */
export function constellationUrl(key: string) {
  return siteUrl(`/constellations/${key}`);
}
