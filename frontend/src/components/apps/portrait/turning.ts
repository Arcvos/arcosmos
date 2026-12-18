// How a portrait's star is turned: its own slow spin, and the reader's drags, which turn it
// any way. Held, it stops; let go, it glides on if it was flicked, and its spin eases back in
// about its own axis, at whatever tilt the drag left it.

/** A 3 × 3 matrix, row by row. */
export type Mat3 = readonly number[];

/** Seconds until a star let go of is spinning at its own pace again. */
const EASE_SECONDS = 1.5;
/** How a flicked star's glide slows: by e each this many seconds. */
const GLIDE_SECONDS = 0.6;
/** The fastest a glide starts, and where it ends, radians per second. */
const GLIDE_MAX = 6;
const GLIDE_STOP = 0.01;
/** A flick's speed is the drag's over its last moments, ms: held still that long, none. */
const FLICK_MS = 80;

function multiply(a: Mat3, b: Mat3): Mat3 {
  return Array.from({ length: 9 }, (_, i) => {
    const row = i - (i % 3);
    const column = i % 3;
    return a[row] * b[column] + a[row + 1] * b[column + 3] + a[row + 2] * b[column + 6];
  });
}

/** A turn by `angle` about the first (x) axis, as a body's north pole tips toward the viewer. */
export function tipped(angle: number): Mat3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

/**
 * A clock in scene seconds that stops while `held`, and eases back to full pace once it
 * isn't. Never held, it keeps the scene's time.
 */
export class HeldClock {
  private last: number | null = null;
  private seconds = 0;
  private pace = 1;

  /** Its time at the scene's `time`, which only moves on. */
  at(time: number, held: boolean) {
    if (this.last === null) this.seconds = time;
    const elapsed = this.last === null ? 0 : time - this.last;
    this.last = time;
    this.pace = held ? 0 : Math.min(1, this.pace + elapsed / EASE_SECONDS);
    this.seconds += elapsed * this.pace * this.pace * (3 - 2 * this.pace);
    return this.seconds;
  }
}

/**
 * One body's turn. `axes` takes the view (x right, y up, z toward the viewer) to the body's
 * axes, its spin axis the second (y), before it has spun: a drag changes it, so the spin
 * goes on about the body's own axis wherever that now points. It spins `rate` radians a
 * second from `phase`.
 */
export class Turning {
  private clock = new HeldClock();
  private last: number | null = null;
  private moves: { at: number; dx: number; dy: number }[] = [];
  /** The glide's speed across the near side, in radii per second: right, up. */
  private glide: [number, number] | null = null;
  held = false;

  constructor(
    private axes: Mat3,
    private readonly rate: number,
    private readonly phase = 0,
  ) {}

  /** The matrix taking the view to the turning body, at the scene's `time`. */
  at(time: number): Mat3 {
    const elapsed = this.last === null ? 0 : time - this.last;
    this.last = time;
    if (this.glide && elapsed > 0) {
      const [vx, vy] = this.glide;
      // The way it goes in `elapsed`, slowing as it goes.
      const decay = Math.exp(-elapsed / GLIDE_SECONDS);
      const way = GLIDE_SECONDS * (1 - decay);
      this.turn(vx * way, vy * way);
      this.glide = Math.hypot(vx, vy) * decay < GLIDE_STOP ? null : [vx * decay, vy * decay];
    }
    const a = this.clock.at(time, this.held) * this.rate + this.phase;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return multiply([c, 0, s, 0, 1, 0, -s, 0, c], this.axes);
  }

  /** Whether it's held or gliding, so it moves faster than its spin. */
  get moving() {
    return this.held || this.glide !== null;
  }

  grab() {
    this.held = true;
    this.glide = null;
    this.moves = [];
  }

  /**
   * Turns the held body so its near side goes `dx` right and `dy` up, in its radii: at the
   * middle of the disk, the surface follows the pointer. `at` is the move's time, ms.
   */
  drag(dx: number, dy: number, at: number) {
    this.turn(dx, dy);
    this.moves = this.moves.filter((m) => at - m.at < FLICK_MS);
    this.moves.push({ at, dx, dy });
  }

  /** Lets go at `at`, ms, to glide on at the speed it was flicked; or with null, at rest. */
  release(at: number | null) {
    this.held = false;
    const recent = at === null ? [] : this.moves.filter((m) => at - m.at < FLICK_MS);
    this.moves = [];
    if (recent.length === 0) return;
    const sum = (f: (m: { dx: number; dy: number }) => number) =>
      (recent.reduce((total, m) => total + f(m), 0) * 1000) / FLICK_MS;
    const vx = sum((m) => m.dx);
    const vy = sum((m) => m.dy);
    const k = Math.min(1, GLIDE_MAX / Math.max(Math.hypot(vx, vy), 1e-9));
    this.glide = [vx * k, vy * k];
  }

  private turn(dx: number, dy: number) {
    const angle = Math.hypot(dx, dy);
    if (angle === 0) return;
    // About the axis in the screen's plane square to the way it goes: (-dy, dx, 0).
    const x = -dy / angle;
    const y = dx / angle;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const k = 1 - c;
    // That turn's inverse: what is now at a place in the view was where it takes it.
    this.axes = multiply(this.axes, [
      c + x * x * k,
      x * y * k,
      -y * s,
      x * y * k,
      c + y * y * k,
      x * s,
      y * s,
      -x * s,
      c,
    ]);
  }
}

/** A star's turning: its pole tipped toward the viewer, by its seed, as is where it starts. */
export function starTurning(seed: number, rate: number) {
  return new Turning(tipped(0.3 + 0.25 * seed), rate, seed * 2 * Math.PI);
}
