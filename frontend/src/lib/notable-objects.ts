// The objects whose pages the sitemap lists (lib/sitemap.ts): the ones people search for by
// name. Their pages are found by resolving each name (server/object-pages.ts), so a name
// here only has to resolve; one that doesn't, or names several objects, is left out.
//
// Other object pages are found through links: each constellation's table links its stars,
// and an object's page links its planets, members and parents.

import { FIGURES } from "#/components/apps/constellations/figures";
import { LITERATURE_STARS } from "#/components/sources/literature-stars";

/** Well-known objects beyond the constellations' figures and the literature compilation. */
const NAMED = [
  // The Solar System.
  "Sun",
  "Mercury",
  "Venus",
  "Earth",
  "Mars",
  "Jupiter",
  "Saturn",
  "Uranus",
  "Neptune",
  // The nearest stars, and other famous ones nearby.
  "Proxima Centauri",
  "alf Cen A",
  "alf Cen B",
  "Barnard's star",
  "Wolf 359",
  // Lalande 21185, a name that doesn't resolve yet.
  "HD 95735",
  "Sirius B",
  "UV Ceti",
  "Ross 154",
  "Ross 248",
  "eps Eri",
  "Lacaille 9352",
  "Ross 128",
  "61 Cyg A",
  "61 Cyg B",
  "Procyon",
  "eps Ind",
  "tau Cet",
  "Luyten's star",
  "Teegarden's star",
  "Kapteyn's star",
  "Van Maanen's star",
  "Luhman 16",
  "WISE J085510.83-071442.5",
  "Gliese 581",
  "Gliese 667 C",
  // The brightest stars, and famous ones farther away.
  "Vega",
  "Arcturus",
  "Canopus",
  "Capella",
  "Achernar",
  "Fomalhaut",
  "Polaris",
  "Mira",
  "eta Car",
  "RMC 136a1",
  "KIC 8462852",
  "Przybylski's star",
  // Cygnus X-1, whose names don't resolve yet.
  "V* V1357 Cyg",
  "Sgr A*",
  // Exoplanets and their stars.
  "TRAPPIST-1",
  "TRAPPIST-1 b",
  "TRAPPIST-1 c",
  "TRAPPIST-1 d",
  "TRAPPIST-1 e",
  "TRAPPIST-1 f",
  "TRAPPIST-1 g",
  "TRAPPIST-1 h",
  "Proxima Centauri b",
  "51 Peg",
  "51 Peg b",
  "HD 209458",
  "HD 209458 b",
  "HD 189733 b",
  "Kepler-22 b",
  "Kepler-452 b",
  "Kepler-186 f",
  "Kepler-16 b",
  "Kepler-90",
  "Kepler-11",
  "GJ 1214 b",
  "WASP-12 b",
  "WASP-121 b",
  "55 Cnc e",
  "LHS 1140 b",
  "K2-18 b",
  "TOI-700 d",
  "HR 8799",
  "bet Pic b",
  "Ross 128 b",
  "Teegarden's star b",
  // Clusters, nebulae and galaxies.
  "M 31",
  "M 33",
  "M 51",
  "M 81",
  "M 82",
  "M 87",
  "M 104",
  "LMC",
  "SMC",
  "Pleiades",
  "Hyades",
  "M 13",
  "omega Cen",
  "47 Tuc",
  "M 42",
  "M 1",
  "M 57",
  "M 16",
  "Horsehead Nebula",
  "Carina Nebula",
  "Helix Nebula",
  "Cat's Eye Nebula",
  "Cen A",
];

/** Every name the sitemap's object pages come from, each once. */
export function notableNames(): string[] {
  const names = [
    ...NAMED,
    ...LITERATURE_STARS.map((star) => star.q),
    ...FIGURES.flatMap((figure) => figure.stars.map((star) => star.id)),
  ];
  return [...new Set(names)];
}
