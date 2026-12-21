// The magnitudes instrument's situation as the page makes it, from the lists the API gave on
// 2026-12-20 (fixture.ts), for the tests of its lab interface and of the labs that use it.
import { BRIGHT_ROWS, NEAR_ROWS } from "./fixture";
import { situationOf, type Situation } from "./lab";
import { starsOf } from "./model";

/** The situation, with a star picked by its name, or none. */
export function shownSituation(picked?: string): Situation {
  const stars = starsOf(BRIGHT_ROWS, NEAR_ROWS);
  const key = picked ? stars.stars.find((s) => s.name === picked)?.key : undefined;
  if (picked && !key) throw new Error(`No star named ${picked}.`);
  return situationOf(stars, key);
}
