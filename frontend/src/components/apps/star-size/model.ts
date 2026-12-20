// The star size instrument's drawing, as numbers: stars standing in a row on one line, each as
// wide as it looks from some distance, all on one scale of angles. From Earth each is at its
// own distance. Then every star moves to the same one, and the row shows how wide they really
// are: a star's true width is how wide it looks times how far it is. The scale never changes,
// so a star's drawn width changes only because its distance does.
import { q, roundToSignificant } from "@arcosmos/astronomy";
import type { Measurement } from "api/rpc";
import { groupThousands, oneSigma } from "#/components/apps/format";
import type { ObjectData } from "#/components/apps/lookup/types";
import type { ChainView } from "#/components/apps/scale/chain";
import type { Radius } from "#/components/apps/sizes/radius";
import type { Box } from "#/components/apps/viewport/insets";

/** A star with a measured width on the sky and a distance. */
export interface MeasuredStar {
  /** How wide it looks from Earth, in milliarcseconds. */
  mas: number;
  /** Its distance from the Sun, in light-years. */
  ly: number;
}

/** The measurements a star is drawn from, as their catalogs publish them. */
export interface StarMeasures extends MeasuredStar {
  /** Their one-sigma errors, in the same units; null where none is given. */
  masError: number | null;
  lyError: number | null;
  width: Measurement;
  distance: Measurement;
}

/**
 * What the API worked a star's radius out from: the angular diameter someone measured, and the
 * distance (a parallax, or a published distance) it was turned into a radius at. So the angle
 * times the distance drawn here is the radius every other page gives. Null for a star whose
 * radius doesn't come from a measured angle, or that has no distance.
 */
export function measuresOf(
  object: Pick<ObjectData, "derived">,
  radius: Radius,
): StarMeasures | null {
  if (radius.kind !== "derived") return null;
  const width = radius.derived.inputs.find((m) => m.quantity === "angular_diameter_limb_darkened");
  const away = object.derived.find((d) => d.quantity === "distance");
  const distance = away?.inputs[0];
  if (!width || typeof width.value !== "number" || !away || !distance) return null;
  const mas = (value: number) => q(value, width.unit ?? "mas").to("mas").value;
  const ly = (value: number) => q(value, away.unit ?? "pc").to("ly").value;
  const widthError = oneSigma(width);
  return {
    mas: mas(width.value),
    ly: ly(away.value),
    masError: widthError === null ? null : mas(widthError),
    lyError: away.uncertainty ? ly(away.uncertainty.value) : null,
    width,
    distance,
  };
}

/**
 * How far a star is drawn from, in light-years: its own distance at `moved` 0, `same` at 1,
 * and between them by equal ratios, so a star 8 light-years off and one 800 off both travel
 * the whole time.
 */
export function distanceAt(star: MeasuredStar, same: number, moved: number) {
  return star.ly * (same / star.ly) ** moved;
}

/** How wide a star looks from there, in milliarcseconds: half as wide from twice as far. */
export function widthAt(star: MeasuredStar, same: number, moved: number) {
  return star.mas * (star.ly / distanceAt(star, same, moved));
}

/** The room the row has, in CSS pixels. */
export interface RowSpace {
  width: number;
  /** The tallest a star may be drawn. */
  height: number;
  /** The least width a star is given, however small it looks: its label's. */
  slot: number;
  gap: number;
}

/** A star as drawn: its center from the row's left edge, and its width, in CSS pixels. */
export interface Disk {
  x: number;
  width: number;
}

/** Each star's share of the row: its drawn width, or its label's where that's wider. */
const shares = (widths: number[], { slot }: RowSpace) => widths.map((w) => Math.max(w, slot));

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);

/** The row's space with its labels' slots narrowed to what fits, however narrow the window. */
function fitted(space: RowSpace, stars: number): RowSpace {
  const room = Math.max(stars, space.width - space.gap * (stars - 1));
  return { ...space, slot: Math.min(space.slot, room / stars) };
}

/**
 * The scale the row is drawn on, in CSS pixels per milliarcsecond: the largest at which it fits
 * as the stars look from Earth, and, if it `moves`, once they're all `same` light-years away
 * too. Between the two it fits as well: each star's width on the way is at most its
 * straight-line value.
 */
export function scaleFor(stars: MeasuredStar[], same: number, space: RowSpace, moves = true) {
  const room = fitted(space, stars.length);
  const free = room.width - room.gap * (stars.length - 1);
  const fits = (scale: number, moved: number) => {
    const widths = stars.map((s) => widthAt(s, same, moved) * scale);
    return Math.max(...widths) <= room.height && sum(shares(widths, room)) <= free + 1e-6;
  };
  const fitsAll = (scale: number) => fits(scale, 0) && (!moves || fits(scale, 1));
  let low = 0;
  let high = room.height / Math.max(...stars.map((s) => s.mas));
  if (fitsAll(high)) return high;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (fitsAll(mid)) low = mid;
    else high = mid;
  }
  return low;
}

/** The row, left to right in the order given and centered in its space, each star so far `moved`. */
export function rowAt(
  stars: MeasuredStar[],
  same: number,
  moved: number[],
  scale: number,
  space: RowSpace,
): Disk[] {
  const room = fitted(space, stars.length);
  const widths = stars.map((s, i) => widthAt(s, same, moved[i]) * scale);
  const each = shares(widths, room);
  let left = (room.width - sum(each) - room.gap * (stars.length - 1)) / 2;
  return widths.map((width, i) => {
    const x = left + each[i] / 2;
    left += each[i] + room.gap;
    return { x, width };
  });
}

/** The widest any star is drawn, as seen from Earth or, if the row `moves`, the same distance. */
export function tallest(stars: MeasuredStar[], same: number, scale: number, moves = true) {
  const ends = moves ? [0, 1] : [0];
  return scale * Math.max(...stars.flatMap((s) => ends.map((moved) => widthAt(s, same, moved))));
}

/** Where the row stands in the frame, in CSS pixels: its left edge, and the line under the stars. */
export interface Stand {
  left: number;
  floor: number;
}

/**
 * The stars as the chain's renderer draws them (startChain), each shown as much as `alpha`, in
 * a frame of this size with no insets: lengths in frame heights, from the frame's middle, up
 * positive.
 */
export function viewOf(
  disks: Disk[],
  alpha: number[],
  { left, floor }: Stand,
  frame: { width: number; height: number },
): ChainView {
  const h = Math.max(1, frame.height);
  return {
    centers: disks.map((d) => [
      (left + d.x - frame.width / 2) / h,
      (frame.height / 2 - (floor - d.width / 2)) / h,
    ]),
    radii: disks.map((d) => d.width / 2 / h),
    shown: alpha.map((a) => a > 0),
    alpha,
    sky: 1,
    place: null,
  };
}

/**
 * The band of a frame `height` tall that the lab's pieces (the steps, the card) leave free
 * across its whole width: below those in its upper half, above those in its lower.
 */
export function openBand(pieces: Box[], height: number): { top: number; bottom: number } {
  let top = 0;
  let bottom = height;
  for (const box of pieces) {
    if ((box.top + box.bottom) / 2 < height / 2) top = Math.max(top, box.bottom);
    else bottom = Math.min(bottom, box.top);
  }
  return { top, bottom: Math.max(top, bottom) };
}

/**
 * A number on a label, to `digits` significant digits, zeros kept: "6.0", "0.52", "863". They
 * line up as they count, and say no more than a glance takes in.
 */
export function atAGlance(value: number, digits: number) {
  const text = value.toPrecision(digits);
  // A number with more digits than that comes in powers of ten: "1.23e+4".
  return text.includes("e") ? groupThousands(roundToSignificant(value, digits)) : text;
}

/**
 * From how far, in kilometers, something `across` meters wide looks as wide as this angle: how
 * small a star looks, against a thing in the hand.
 */
export function looksLikeFrom(mas: number, across: number) {
  return across / q(mas, "mas").to("rad").value / 1000;
}
