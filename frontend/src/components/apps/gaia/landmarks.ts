// The stars the map always names, where there's room: a handful most people know, so a reader
// can tell where the sky they know is among millions of unnamed stars. Every other star is
// named only while picked or hovered (map.ts, drawStarLabels). Chosen by hand; add a name here
// to name one more.
//
// Most are among the map's own stars, found here by their canonical name: the Sun, the
// nearby-stars catalogs' within 20 ly (Sirius), and the sky's brightest from Hipparcos
// (bright.ts: Rigel, Deneb). The others are looked for in the Gaia field once it's ready, as a
// search finds a star there (GaiaView, fieldLandmark), and named as written here: the Garnet
// Star (mu Cep) and Rho Cassiopeiae are too faint for the brightest, and Hipparcos's parallax
// can't place the Garnet Star.
// Each field landmark costs its object and its Gaia record from the API, and a node's ids,
// per page load.
import type { MapStar } from "./stars";

export const LANDMARKS: readonly string[] = [
  // Near the Sun.
  "Sun",
  "Sirius",
  "Vega",
  "Arcturus",
  "Aldebaran",
  // Orion, 150 to 270 pc.
  "Betelgeuse",
  "Rigel",
  "Alnitak",
  // Farther out, each in a direction of its own (galactic longitude).
  "Antares", // Scorpius, 170 pc (l 352)
  "Canopus", // Carina, 95 pc (l 261)
  "Polaris", // the north star, 133 pc (l 123)
  "Deneb", // Cygnus, 433 pc (l 84)
  "Garnet Star", // mu Cep, Cepheus, about 1,280 pc (l 101), in the field
  "Rho Cassiopeiae", // Cassiopeia, about 2,280 pc (l 115), in the field
];

/**
 * The landmarks among the map's own stars, matched by name (case aside) to a star with an
 * Arcosmos object, the first such star of each name; and the names none of them has, to look
 * for in the field.
 */
export function ownLandmarks(stars: readonly MapStar[], names: readonly string[] = LANDMARKS) {
  const byName = new Map<string, MapStar>();
  for (const star of stars) {
    if (!star.named) continue;
    const name = star.label.toLowerCase();
    if (!byName.has(name)) byName.set(name, star);
  }
  const found: MapStar[] = [];
  const missing: string[] = [];
  for (const name of names) {
    const star = byName.get(name.toLowerCase());
    if (star) found.push(star);
    else missing.push(name);
  }
  return { found, missing };
}
