// The Milky Way map's star field comes to rest with the camera still, and never holds more
// stars than its pool: FieldLoader's schedule() and upload().
// @models frontend/src/components/apps/gaia/field/loader.ts schedule upload makeRoom
// @control COUNTS_ON_ITS_WAY=false DROPS_WHAT_DOESNT_FIT=false breaks theMapComesToRest
//
// A prefetched node asked for while the wanted ones were still on their way arrived to a full
// pool, waited there for room that never came, and had the map draw every frame meanwhile.
//
// The budget is 2 stars and the pool 3 (1.5 times it). Wanted nodes w1 and w2 hold 1 star
// each, and the prefetched node p holds 2.
const COUNTS_ON_ITS_WAY = true; // schedule(): room is less what's pending and arrived
const DROPS_WHAT_DOESNT_FIT = true; // upload(): a prefetched node with no room is dropped

type Id = "w1" | "w2" | "p";
type Phase = "absent" | "pending" | "arrived" | "loaded";
const ORDER: Id[] = ["w1", "w2", "p"]; // [...s.wanted, ...s.prefetch]
const COUNT = { w1: 1, w2: 1, p: 2 };
const POOL = 3;

let phase: { w1: Phase; w2: Phase; p: Phase } = { w1: "absent", w2: "absent", p: "absent" };
let frameAsked = true;

const held = (phases: Phase[]) =>
  ORDER.reduce((n, id) => n + (phases.includes(phase[id]) ? COUNT[id] : 0), 0);

/** @fair fetchNode(): whichever node's bytes come next. */
export function nodeArrives(id: Id): void {
  if (phase[id] !== "pending") return;
  phase = { ...phase, [id]: "arrived" };
  frameAsked = true; // onChange()
}
/** @fair StarMap draws a frame that was asked for; `busy` asks for the next. */
export function frame(): void {
  if (!frameAsked) return;
  // upload(): the wanted first. makeRoom() evicts what isn't wanted until one fits.
  for (const id of ORDER) {
    if (phase[id] !== "arrived") continue;
    const fits = held(["loaded"]) + COUNT[id] <= POOL;
    if (id === "p" && !fits) {
      if (!DROPS_WHAT_DOESNT_FIT) break;
      phase = { ...phase, p: "absent" };
      continue;
    }
    if (!fits) phase = { ...phase, p: "absent" };
    phase = { ...phase, [id]: "loaded" };
  }
  const uploading = ORDER.some((id) => phase[id] === "arrived");
  // schedule(): prefetching never evicts, so it only fills free room.
  let room = POOL - held(COUNTS_ON_ITS_WAY ? ["loaded", "pending", "arrived"] : ["loaded"]);
  for (const id of ORDER) {
    if (phase[id] !== "absent") continue;
    if (id === "p" && COUNT[id] > room) continue;
    room -= COUNT[id];
    phase = { ...phase, [id]: "pending" };
  }
  frameAsked = uploading; // the fade and the cutoff's easing end by themselves
}

export function thePoolHoldsAtMostItsSize(): boolean {
  return held(["loaded"]) <= POOL;
}
/** @eventuallyAlways */
export function theMapComesToRest(): boolean {
  return !frameAsked;
}
