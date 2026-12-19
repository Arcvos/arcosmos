// The boxes a class drew on a diagram, as the results draw them over it: how each kind of box
// looks, what its label says, and where the label goes. Units are the plot's own pixels.
import type { AnswerRow, Box } from "./tally";

/** Where something is on the plot, CSS pixels. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The line each kind of wrong box is drawn with, so each can be told from the next. */
const DASHES = ["", "7 5", "2 4", "10 4 2 4"];

/** Each row's line: the right boxes solid purple, the wrong ones orange, a dash to each kind. */
export function boxLooks(rows: AnswerRow[]) {
  let wrong = 0;
  return rows.map((row) => ({
    color: row.right ? "var(--color-nebula-soft)" : "var(--color-warm)",
    dash: row.right ? "" : DASHES[wrong++ % DASHES.length],
  }));
}

/** What a label on the plot calls a kind of box: "Red dwarfs instead", for "Boxed the red dwarfs instead". */
export function boxLabel({ label }: AnswerRow) {
  const text = label.replace(/^Boxed (the )?/, "").replace(/:.*$/, "");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The box in the middle of a kind's: each side where the middle box has it. */
export function typicalBox(boxes: AnswerRow["boxes"]): Box | null {
  if (boxes.length === 0) return null;
  const middle = (side: keyof Box) => {
    const sorted = boxes
      .flatMap(({ box, count }) => Array.from({ length: count }, () => box[side]))
      .sort((a, b) => a - b);
    return sorted[sorted.length >> 1];
  };
  return { x0: middle("x0"), x1: middle("x1"), y0: middle("y0"), y1: middle("y1") };
}

const overlap = (a: Area, b: Area) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** The height of a label, and the room between it and its box. */
const HEIGHT = 22;
const GAP = 4;

/**
 * Where each label goes beside its box: over it, else under it, at its left end, its right
 * or its middle, the first place inside the plot and clear of the labels placed before. Null
 * where there's none: the list under the plot names every kind anyway. `written` is what the
 * drawing itself has written, which no label covers.
 */
export function placeLabels(
  labels: { box: Area; width: number }[],
  plot: { width: number; height: number },
  written: Area[] = [],
): (Area | null)[] {
  const taken = [...written];
  return labels.map(({ box, width }) => {
    const left = Math.max(0, box.x);
    const right = Math.min(plot.width, box.x + box.width);
    const across = [left, right - width, (left + right - width) / 2];
    const down = [box.y - HEIGHT - GAP, box.y + box.height + GAP, box.y + GAP];
    const place = down
      .flatMap((y) => across.map((x) => ({ x, y, width, height: HEIGHT })))
      .find(
        (at) =>
          at.x >= 0 &&
          at.y >= 0 &&
          at.x + width <= plot.width &&
          at.y + HEIGHT <= plot.height &&
          !taken.some((other) => overlap(at, other)),
      );
    if (place) taken.push(place);
    return place ?? null;
  });
}
