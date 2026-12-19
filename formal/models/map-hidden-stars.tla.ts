// The Milky Way map never draws a star twice: one the map draws itself is hidden in the
// field's node too, whenever the two come. FieldLoader's setHidden() and fetchNode().
// @models frontend/src/components/apps/gaia/field/loader.ts setHidden fetchNode upload
// @models frontend/src/components/apps/gaia/GaiaView.tsx setFoundStars
// @control DROPS_ARRIVED=false breaks noStarIsDrawnTwice
//
// Nodes are marked as they arrive, with the stars hidden at that moment. A star found between
// a node's arrival and its upload was left unmarked, and drawn twice as bright.
const DROPS_ARRIVED = true; // setHidden() drops arrived nodes too, not only loaded and pending

let phase: "absent" | "pending" | "arrived" | "loaded" = "absent";
/** Whether the node's bytes were marked with the star the map found later. */
let marked = false;
let mapDrawsStar = false; // GaiaView: a searched star's own row came
let loaderHidesStar = false; // FieldLoader.hidden
let frameAsked = true;

/** GaiaView.find(): the searched star's row arrives, and the map draws it. */
export function starFound(): void {
  if (mapDrawsStar) return;
  mapDrawsStar = true;
  frameAsked = true;
}
/** fetchNode(): the bytes come, marked with the stars hidden as they were asked for. */
export function nodeArrives(): void {
  if (phase !== "pending") return;
  phase = "arrived";
  frameAsked = true;
}
/** StarMap's fieldFrame(): setHidden() if it changed, then frame(), which uploads and schedules. */
export function frame(uploadBudgetLeft: boolean): void {
  if (!frameAsked) return;
  frameAsked = false;
  if (mapDrawsStar !== loaderHidesStar) {
    loaderHidesStar = mapDrawsStar;
    if (phase !== "arrived" || DROPS_ARRIVED) phase = "absent";
  }
  if (phase === "arrived") {
    if (uploadBudgetLeft) phase = "loaded";
    else frameAsked = true; // some left for the next frame: busy
  }
  if (phase === "absent") {
    phase = "pending";
    marked = loaderHidesStar;
  }
}

export function noStarIsDrawnTwice(): boolean {
  return !(phase === "loaded" && loaderHidesStar && !marked);
}
