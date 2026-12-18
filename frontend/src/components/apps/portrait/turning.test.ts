import { describe, expect, it } from "vite-plus/test";
import { HeldClock, starTurning, type Mat3, type Turning } from "./turning";

/** Where a point of the view is on the body. */
const bodyPoint = (m: Mat3, [x, y, z]: number[]) =>
  [0, 3, 6].map((r) => m[r] * x + m[r + 1] * y + m[r + 2] * z);
/** Where a point of the body is in the view: the inverse, a rotation's transpose. */
const viewPoint = (m: Mat3, [x, y, z]: number[]) =>
  [0, 1, 2].map((c) => m[c] * x + m[c + 3] * y + m[c + 6] * z);

function expectClose(a: readonly number[], b: readonly number[], digits = 9) {
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));
}

const NEAR = [0, 0, 1];
const SEED = 0.37;

/** Plays frames from `from` for `seconds`, and gives the last one's matrix. */
function play(turning: Turning, from: number, seconds: number, fps = 60) {
  let m = turning.at(from);
  for (let i = 1; i <= seconds * fps; i++) m = turning.at(from + i / fps);
  return m;
}

describe("a star's turning", () => {
  it("spins about its tipped axis when left alone, the same at any frame rate", () => {
    const rate = 0.05;
    for (const fps of [10, 60]) {
      const m = play(starTurning(SEED, rate), 2, 40, fps);
      // As the shader turned it before drags: tipped, then spun.
      const tilt = 0.3 + 0.25 * SEED;
      const a = 42 * rate + SEED * 2 * Math.PI;
      const tip = [0, -Math.sin(tilt), Math.cos(tilt)];
      expectClose(bodyPoint(m, NEAR), [
        tip[0] * Math.cos(a) + tip[2] * Math.sin(a),
        tip[1],
        -tip[0] * Math.sin(a) + tip[2] * Math.cos(a),
      ]);
    }
  });

  it("follows a drag: what was nearest goes the way it was dragged, by its radii", () => {
    for (const [dx, dy] of [
      [0.4, 0],
      [0, 0.4],
      [-0.2, 0.3],
    ]) {
      const turning = starTurning(SEED, 0.05);
      const nearest = bodyPoint(turning.at(2), NEAR);
      turning.grab();
      turning.drag(dx, dy, 0);
      const angle = Math.hypot(dx, dy);
      const reach = Math.sin(angle) / angle;
      expectClose(viewPoint(turning.at(2), nearest), [dx * reach, dy * reach, Math.cos(angle)]);
    }
  });

  it("stays a rotation after many drags", () => {
    const turning = starTurning(SEED, 0.05);
    turning.grab();
    for (let i = 0; i < 20_000; i++) turning.drag(Math.sin(i) / 9, Math.cos(i * 1.7) / 9, i);
    const m = turning.at(2);
    const rows = [m.slice(0, 3), m.slice(3, 6), m.slice(6, 9)];
    rows.forEach((a, i) =>
      rows.forEach((b, j) =>
        expect(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]).toBeCloseTo(i === j ? 1 : 0, 9),
      ),
    );
  });

  it("holds still while held, then spins again about its own axis as the drag left it", () => {
    const rate = 0.3;
    const turning = starTurning(SEED, rate);
    turning.at(2);
    turning.grab();
    turning.drag(0.5, -0.8, 0);
    const held = turning.at(2.1);
    expectClose(play(turning, 2.1, 5), held);

    // Let go long after the last move, so nothing glides.
    turning.release(5000);
    expect(turning.moving).toBe(false);
    const pole = viewPoint(held, [0, 1, 0]);
    const settled = play(turning, 7.1, 3);
    expectClose(viewPoint(settled, [0, 1, 0]), pole);
    // Up to its own pace again: in a second more it turns by `rate`.
    const later = play(turning, 10.1, 1);
    const mark = viewPoint(settled, [1, 0, 0]);
    const moved = viewPoint(later, [1, 0, 0]);
    const turned = Math.acos(mark.reduce((sum, v, i) => sum + v * moved[i], 0));
    expect(turned).toBeCloseTo(rate, 6);
  });

  it("glides on when flicked, slowing to rest, and stops when grabbed", () => {
    const flick = () => {
      // No spin of its own, so only the glide moves it.
      const turning = starTurning(SEED, 0);
      turning.at(2);
      turning.grab();
      for (let t = 0; t <= 160; t += 16) turning.drag(0.02, 0, t);
      turning.release(165);
      return turning;
    };
    const turning = flick();
    const nearest = bodyPoint(turning.at(2), NEAR);
    expect(turning.moving).toBe(true);
    const soon = viewPoint(play(turning, 2, 0.1), nearest);
    expect(soon[0]).toBeGreaterThan(0.05);
    expect(soon[1]).toBeCloseTo(0, 9);
    const rest = play(turning, 2.1, 6);
    expect(turning.moving).toBe(false);
    expectClose(play(turning, 8.1, 1), rest);

    const caught = flick();
    caught.at(2);
    caught.at(2.1);
    caught.grab();
    expectClose(play(caught, 2.1, 1), caught.at(3.1));
  });

  it("doesn't glide when the browser takes the pointer, nor with time at rest", () => {
    const cancelled = starTurning(SEED, 0);
    cancelled.grab();
    cancelled.drag(0.3, 0, 0);
    cancelled.release(null);
    expect(cancelled.moving).toBe(false);

    // Reduced motion draws its one still again: the same time, so nothing moves by itself.
    const still = starTurning(SEED, 0.05);
    still.at(4);
    still.grab();
    still.drag(0.3, 0, 0);
    still.release(5);
    expectClose(still.at(4), still.at(4));
  });
});

describe("a held clock", () => {
  it("keeps the scene's time until held, and eases back to its pace", () => {
    const clock = new HeldClock();
    expect(clock.at(2, false)).toBe(2);
    expect(clock.at(3, false)).toBeCloseTo(3, 9);
    expect(clock.at(5, true)).toBeCloseTo(3, 9);
    const early = clock.at(5.1, false) - 3;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(0.01);
    for (let t = 5.2; t < 8; t += 0.1) clock.at(t, false);
    const before = clock.at(8, false);
    expect(clock.at(9, false) - before).toBeCloseTo(1, 9);
  });
});
