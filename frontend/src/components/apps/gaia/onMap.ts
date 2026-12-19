// Which objects the Milky Way map can fly to, as far as an object's own answer (GET /objects/{q})
// tells: what its page needs to know before it offers the map (lookup/ObjectActions.tsx). The map
// finds a star by the same steps (GaiaView.tsx, find).
import type { ObjectData } from "#/components/apps/lookup/types";

/**
 * How faint the map draws the sky's brightest stars from Hipparcos, in its own magnitude Hp:
 * about 165 stars. Gaia lacks nearly every star brighter than Hp 2 and many fainter.
 */
export const BRIGHT_HP_MAX = 3;

/** What a Gaia id may stand for on the map. Gaia's ids also name galaxies, which it can't place. */
const STARS = new Set(["star", "brown_dwarf", "multiple_star"]);

/** The nearby-stars catalogs, which the map draws a searched star from. */
const NEARBY = new Set(["cns5", "gcns"]);

/**
 * Whether the map has the object, as one of:
 * - a star or star system Gaia measured, in either release an octree holds;
 * - one of the sky's brightest, from Hipparcos, at the API's distance from the Sun (bright.ts);
 * - a nearby star with a Hipparcos record: CNS5 gives those Gaia couldn't measure a G from
 *   Hipparcos, so the map draws them. One with no G of either kind, such as a cold brown
 *   dwarf, isn't drawn.
 */
export function isOnMap(object: ObjectData): boolean {
  const { object_type: type, identifiers, sources, measurements, derived } = object;
  const inGaia = identifiers.some((i) => i.namespace === "gaia_dr3" || i.namespace === "gaia_dr4");
  if (inGaia && type !== null && STARS.has(type)) return true;
  if (!sources.some((s) => s.catalog === "hipparcos")) return false;
  if (sources.some((s) => NEARBY.has(s.catalog))) return true;
  const hp = measurements.find((m) => m.quantity === "magnitude_hipparcos_hp")?.value;
  return (
    hp != null && Number(hp) <= BRIGHT_HP_MAX && derived.some((d) => d.quantity === "distance")
  );
}
