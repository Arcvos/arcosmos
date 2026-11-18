import { describe, expect, it } from "vite-plus/test";
import { freeArea, insetsOf, NO_INSETS, type Box } from "./insets";

const box = (left: number, top: number, w: number, h: number): Box => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});

// A desktop frame, 1390 by 800, at (25, 77), with the controls in a column at its right.
const DESK = box(25, 77, 1390, 800);
const DESK_CONTROLS = box(25 + 1390 - 48, 77 + 16, 32, 180);
// A phone frame, 390 by 780, under a 64 px header.
const PHONE = box(0, 64, 390, 780);
const PHONE_CONTROLS = box(390 - 44, 64 + 8, 36, 200);

describe("insetsOf", () => {
  it("takes a column off the left for a desktop panel, and the controls off the right", () => {
    const panel = box(41, 93, 544, 260);
    const insets = insetsOf(DESK, { top: panel, bottom: null }, DESK_CONTROLS);
    expect(insets).toEqual({ top: 0, right: 48, bottom: 0, left: 41 + 544 - 25 });
  });

  it("counts a short open panel as a column too", () => {
    const panel = box(41, 93, 544, 170);
    expect(insetsOf(DESK, { top: panel, bottom: null }, DESK_CONTROLS).left).toBe(41 + 544 - 25);
  });

  it("ignores a panel hidden to a pill", () => {
    const pill = box(41, 93, 230, 36);
    expect(insetsOf(DESK, { top: pill, bottom: null }, DESK_CONTROLS).left).toBe(0);
  });

  it("takes bands off the top and bottom for a phone's full-width panels", () => {
    const panel = box(8, 72, 334, 250);
    const picked = box(8, 844 - 8 - 190, 334, 190);
    const insets = insetsOf(PHONE, { top: panel, bottom: picked }, PHONE_CONTROLS);
    expect(insets.top).toBe(72 + 250 - 64);
    expect(insets.bottom).toBe(8 + 190);
    // The controls end above the band's bottom, so they take nothing off the side.
    expect(insets.right).toBe(0);
    expect(insets.left).toBe(0);
  });

  it("gives up insets that would leave the visual too little room", () => {
    const tall = box(8, 72, 334, 420);
    const picked = box(8, 844 - 8 - 300, 334, 300);
    const insets = insetsOf(PHONE, { top: tall, bottom: picked }, PHONE_CONTROLS);
    expect(insets.top).toBe(0);
    expect(insets.bottom).toBe(0);
  });

  it("takes nothing with no panels", () => {
    expect(insetsOf(DESK, { top: null, bottom: null }, null)).toEqual(NO_INSETS);
  });
});

describe("freeArea", () => {
  it("centers the visual in what the insets leave", () => {
    const area = freeArea({ top: 0, right: 48, bottom: 0, left: 560 }, 1390, 800);
    expect(area).toEqual({ x: 560 + (1390 - 608) / 2, y: 400, width: 782, height: 800 });
  });
});
