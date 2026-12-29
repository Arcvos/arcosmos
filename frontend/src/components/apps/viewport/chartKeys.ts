// Working a chart from the keyboard: a cursor that arrow keys move over it, to pick what is
// drawn there, and a box they move and size, to select an area. The H–R diagram, the habitable
// zone's chart and the planets' chart share it, so the same keys do the same thing in each, and
// what they do goes through the same calls a pointer's click and drag do.
//
// The places are kept in the chart's own units, so they hold while the view pans and zooms. Each
// key moves a fixed distance on screen: closing in makes the steps finer.

/** Where a chart is drawn in its canvas, CSS pixels. */
export interface ChartRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A place on a chart, in its axes' units: across, then up or down. */
export type Place = [x: number, y: number];

/** The chart as it is drawn now, which the keys read and move. */
export interface ChartSpace {
  rect: ChartRect;
  toScreen: (x: number, y: number) => Place;
  toData: (sx: number, sy: number) => Place;
  /** Moves the chart by a share of its width and height, right and down for positive. */
  pan: (fx: number, fy: number) => void;
  /** Zooms about a point on screen, above 1 closer. */
  zoomAt: (sx: number, sy: number, factor: number) => void;
}

/** How far one press of an arrow key moves, CSS pixels. */
export const KEY_STEP = 16;
/** The least a box may be sized to, CSS pixels. */
const LEAST = 12;
/** How much + and − zoom, as the charts' own buttons do. */
const ZOOM = 1.6;

const ARROWS: Record<string, Place> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const middleOf = ({ left, top, width, height }: ChartRect): Place => [
  left + width / 2,
  top + height / 2,
];

const between = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);

/** How far a span from `low` to `high` reaches out of `from` to `to`: below 0 past the start. */
function past(low: number, high: number, from: number, to: number) {
  return low < from ? low - from : high > to ? high - to : 0;
}

/** What a key did: moved the cursor or the box, kept it, or put it away. */
export type KeyResult = "moved" | "kept" | "cancelled" | null;

/** The cursor or the box the arrow keys are moving. One at a time, or neither. */
export class ChartKeys {
  /** Where the cursor is, while there is one. */
  cursor: Place | null = null;
  /** The box's upper left and lower right corners, as drawn, while there is one. */
  box: [Place, Place] | null = null;

  /** Puts the cursor on a place in view, or else in the middle of the chart. */
  startCursor(space: ChartSpace, from: Place | null) {
    this.box = null;
    this.cursor =
      from && inside(space.rect, space.toScreen(...from))
        ? from
        : space.toData(...middleOf(space.rect));
  }

  /** Puts a box where the last one is, if it's in view, or else over the middle of the chart. */
  startBox(space: ChartSpace, from: [Place, Place] | null) {
    this.cursor = null;
    const { rect } = space;
    if (from && from.every((corner) => inside(rect, space.toScreen(...corner)))) {
      const [a, b] = from.map((corner) => space.toScreen(...corner));
      this.box = [
        space.toData(Math.min(a[0], b[0]), Math.min(a[1], b[1])),
        space.toData(Math.max(a[0], b[0]), Math.max(a[1], b[1])),
      ];
      return;
    }
    const [x, y] = middleOf(rect);
    const [w, h] = [rect.width / 8, rect.height / 8];
    this.box = [space.toData(x - w, y - h), space.toData(x + w, y + h)];
  }

  stop() {
    this.cursor = null;
    this.box = null;
  }

  /** A key pressed on the chart while the cursor or the box is out; null for one that isn't theirs. */
  press(space: ChartSpace, key: string, shift: boolean): KeyResult {
    if (!this.cursor && !this.box) return null;
    if (key === "Enter" || key === " ") return "kept";
    if (key === "Escape") return "cancelled";
    if (key === "+" || key === "=" || key === "-" || key === "_") {
      space.zoomAt(...this.middle(space), key === "+" || key === "=" ? ZOOM : 1 / ZOOM);
      return "moved";
    }
    const arrow = ARROWS[key];
    if (!arrow) return null;
    const [dx, dy] = [arrow[0] * KEY_STEP, arrow[1] * KEY_STEP];
    if (this.cursor) {
      this.cursor = this.#move(space, [this.cursor], dx, dy)[0];
    } else if (this.box && shift) {
      const [first, last] = this.box;
      const [ax, ay] = space.toScreen(...first);
      const [bx, by] = space.toScreen(...last);
      const { rect } = space;
      this.box = [
        first,
        space.toData(
          between(bx + dx, ax + LEAST, Math.max(ax + LEAST, rect.left + rect.width)),
          between(by + dy, ay + LEAST, Math.max(ay + LEAST, rect.top + rect.height)),
        ),
      ];
    } else if (this.box) {
      this.box = this.#move(space, this.box, dx, dy) as [Place, Place];
    }
    return "moved";
  }

  /** The middle of the cursor or the box on screen, kept inside the chart: what a zoom is about. */
  middle(space: ChartSpace): Place {
    const { rect } = space;
    const at = this.cursor
      ? [this.cursor]
      : this.box
        ? this.box
        : [space.toData(...middleOf(rect))];
    const points = at.map((p) => space.toScreen(...p));
    const mean = (axis: 0 | 1) => points.reduce((sum, p) => sum + p[axis], 0) / points.length;
    return [
      between(mean(0), rect.left, rect.left + rect.width),
      between(mean(1), rect.top, rect.top + rect.height),
    ];
  }

  /** Moves places together by a step on screen, and the chart under them past its edge. */
  #move(space: ChartSpace, places: Place[], dx: number, dy: number): Place[] {
    const { rect } = space;
    const moved = places.map((p) => {
      const [x, y] = space.toScreen(...p);
      return [x + dx, y + dy] as Place;
    });
    const xs = moved.map((p) => p[0]);
    const ys = moved.map((p) => p[1]);
    // Only past the edge it's moving toward: a box closed in on may overhang both.
    const overX = past(Math.min(...xs), Math.max(...xs), rect.left, rect.left + rect.width);
    const overY = past(Math.min(...ys), Math.max(...ys), rect.top, rect.top + rect.height);
    const x = Math.sign(overX) === Math.sign(dx) ? overX : 0;
    const y = Math.sign(overY) === Math.sign(dy) ? overY : 0;
    if (x !== 0 || y !== 0) space.pan(-x / rect.width, -y / rect.height);
    return moved.map((p) => space.toData(p[0] - x, p[1] - y));
  }
}

function inside(rect: ChartRect, [x, y]: Place) {
  return (
    x >= rect.left && x <= rect.left + rect.width && y >= rect.top && y <= rect.top + rect.height
  );
}

const DARK = "rgba(4, 4, 14, 0.9)";
const LIGHT = "#ffffff";

/** The keys' cursor: a cross, light over dark, open in the middle so what's under it shows. */
export function drawKeyCursor(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineCap = "round";
  for (const [color, width] of [
    [DARK, 5],
    [LIGHT, 2],
  ] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const [dx, dy] of Object.values(ARROWS)) {
      ctx.moveTo(x + dx * 5, y + dy * 5);
      ctx.lineTo(x + dx * 12, y + dy * 12);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** A corner of a box: the one Shift and the arrow keys move, or the first of two clicked. */
export function drawKeyCorner(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.fillStyle = LIGHT;
  ctx.strokeStyle = DARK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(x - 5, y - 5, 10, 10);
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}
