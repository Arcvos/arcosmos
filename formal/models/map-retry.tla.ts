// A node of the Milky Way map's star field that fails to load is loaded in the end, with the
// camera still and nothing else asking for frames: FieldLoader's fetchNode() and retryLater().
// @models frontend/src/components/apps/gaia/field/loader.ts fetchNode retryLater RETRY_MS
// @control TIMER_ASKS_FOR_A_FRAME=false breaks theNodeLoadsInTheEnd
//
// A failed node could be asked for again after 5 s, but only a frame asks, and nothing drew
// one: the hole in the field stayed until the camera moved.
const TIMER_ASKS_FOR_A_FRAME = true; // retryLater()'s timer calls onChange()

let phase: "absent" | "pending" | "loaded" = "absent";
let failures = 0;
let waiting = false; // failed.get(id).waiting
let frameAsked = true;

/** @fair fetchNode(): the bytes come, or the request fails (at most twice: the network recovers). */
export function requestEnds(ok: boolean): void {
  if (phase !== "pending") return;
  if (!ok && failures >= 2) return;
  if (ok) phase = "loaded"; // arrived, then uploaded by the frame it asks for
  else {
    failures = failures + 1;
    phase = "absent";
    waiting = true;
  }
  frameAsked = true; // onChange()
}
/** @fair RETRY_MS passes. */
export function waitEnds(): void {
  if (!waiting) return;
  waiting = false;
  if (TIMER_ASKS_FOR_A_FRAME) frameAsked = true;
}
/** @fair schedule(), in a frame that was asked for. */
export function frame(): void {
  if (!frameAsked) return;
  frameAsked = false;
  if (phase === "absent" && !waiting) phase = "pending";
}

/** @eventually */
export function theNodeLoadsInTheEnd(): boolean {
  return phase === "loaded";
}
