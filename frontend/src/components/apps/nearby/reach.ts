// Which objects the nearby-stars table (the CNS5 and GCNS catalogs) may hold, as far as an
// object's own answer (GET /objects/{q}) tells: what asks for the stars around it, or not.

/** The nearby-stars catalogs. */
const CATALOGS = new Set(["cns5", "gcns"]);

/** The table ends about 100 pc from the Sun; its farthest star is at 125. */
const FARTHEST_PC = 130;

interface Placed {
  object_type: string | null;
  sources: readonly { catalog: string }[];
  derived: readonly { quantity: string; value: number; unit: string }[];
}

/**
 * Whether an object may be one of the table's stars: it has a record in one of its catalogs,
 * or is near enough. Most of the table's stars are objects SIMBAD names, matched to their row
 * by Gaia id, with no record of those catalogs listed. Only the API can tell for certain, and
 * answers `outside_coverage` for one that isn't. A planet stands for its star there, so it has
 * none of its own.
 */
export function mayBeNearby({ object_type, sources, derived }: Placed): boolean {
  if (object_type === "planet") return false;
  if (sources.some((s) => CATALOGS.has(s.catalog))) return true;
  const distance = derived.find((d) => d.quantity === "distance");
  return distance?.unit === "pc" && distance.value <= FARTHEST_PC;
}
