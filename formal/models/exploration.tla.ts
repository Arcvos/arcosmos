// A sphere the maps count as loaded has its stars on the map, though requests fail and the
// oldest stars go to make room. Otherwise settling there again would load nothing.
// @models frontend/src/components/apps/neighborhood/useExploration.ts MAX_EXPLORED intact failed
// @models frontend/src/components/apps/gaia/useExploration.ts MAX_EXPLORED intact failed
// @models frontend/src/components/apps/neighborhood/explore.ts intact
// @control A_FAILURE_ISNT_LOADED=false breaks aSphereCountedLoadedHasItsStars
// @control FORGETS_EVERY_SPHERE_THAT_LOST_STARS=false breaks aSphereCountedLoadedHasItsStars
//
// A sphere whose request failed counted as loaded all the same, and making room forgot only
// the oldest sphere, however many had lost stars.
//
// The map keeps 3 stars here (50,000 in the app), and the spheres hold 1, 1 and 3.
const A_FAILURE_ISNT_LOADED = true; // if (!failed) loaded.current.push(...)
const FORGETS_EVERY_SPHERE_THAT_LOST_STARS = true; // intact()

type Place = "p" | "q" | "r";
const SIZE = { p: 1, q: 1, r: 3 };
const MAX_EXPLORED = 3;

let loaded: Place[] = [];
let loading: Place | null = null;
/** Each explored star, by the sphere it came with, oldest first. */
let stars: Place[] = [];

const starsOf = (place: Place) => stars.filter((s) => s === place).length;

/** explore(): the camera settles where no loaded or loading sphere covers it. */
export function settle(place: Place): void {
  if (loading !== null || loaded.includes(place)) return;
  loading = place;
}
/** The request's end: its stars, an error, or no answer. */
export function answered(ok: boolean): void {
  if (loading === null) return;
  const place = loading;
  loading = null;
  if (ok) {
    stars = stars.filter((s) => s !== place); // stars.delete(key); stars.set(key, star)
    for (let i = 0; i < SIZE[place]; i++) stars = [...stars, place];
    const over = stars.length > MAX_EXPLORED;
    while (stars.length > MAX_EXPLORED) stars = stars.slice(1);
    if (over)
      loaded = FORGETS_EVERY_SPHERE_THAT_LOST_STARS
        ? loaded.filter((p) => starsOf(p) === SIZE[p])
        : loaded.slice(1);
  }
  if (ok || !A_FAILURE_ISNT_LOADED) loaded = [...loaded, place];
}

export function aSphereCountedLoadedHasItsStars(): boolean {
  return loaded.every((p) => starsOf(p) === SIZE[p]);
}
