// The star size instrument's situation, made by hand for the tests of its lab interface and of
// the labs that use it: the values the API gave on 2026-12-20.
import type { Situation, StarFacts } from "./lab";
import { SAME_DISTANCE } from "./rows";

const star = (
  name: string,
  mas: [number, number],
  ly: [number, number],
  suns: [number, number],
): StarFacts => ({
  name,
  mas: { value: mas[0], error: mas[1] },
  ly: { value: ly[0], error: ly[1] },
  suns: { value: suns[0], error: suns[1] },
});

/** The page with every star drawn, and `stars` changed in it. */
export function shownSituation(stars: Partial<Situation["stars"]> = {}): Situation {
  return {
    stars: {
      Arcturus: star("Arcturus", [20.95, 0.2], [36.717, 0.223], [25.357, 0.287]),
      Aldebaran: star("Aldebaran", [21.099, 0.21], [66.645, 1.06], [46.352, 0.87]),
      Sirius: star("Sirius", [5.993, 0.108], [8.601, 0.005], [1.6992, 0.031]),
      Rigel: star("Rigel", [2.606, 0.009], [862.8, 77], [74.124, 6.6]),
      Betelgeuse: star("Betelgeuse", [42.49, 0.06], [562.34, 38.8], [787.7, 54.3]),
      ...stars,
    },
    same: SAME_DISTANCE,
  };
}
