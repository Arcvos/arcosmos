import { describe, expect, it } from "vite-plus/test";
import { freeArea, insetsOf, NO_INSETS, type Box } from "./insets";

const box = (left: number, top: number, w: number, h: number): Box => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});

// A desktop frame, 1390 by 800, and a phone's, 390 by 780.
const DESK = { width: 1390, height: 800 };
const PHONE = { width: 390, height: 780 };

describe("insetsOf", () => {
  it("takes a column off the left for a desktop card", () => {
    const card = box(12, 12, 352, 776);
    expect(insetsOf(DESK, card)).toEqual({ top: 0, right: 0, bottom: 0, left: 12 + 352 });
  });

  it("takes a band off the bottom for a phone's sheet", () => {
    const sheet = box(8, 780 - 8 - 300, 374, 300);
    expect(insetsOf(PHONE, sheet)).toEqual({ top: 0, right: 0, bottom: 8 + 300, left: 0 });
  });

  it("gives up insets that would leave the visual too little room", () => {
    const tall = box(8, 780 - 8 - 520, 374, 520);
    expect(insetsOf(PHONE, tall).bottom).toBe(0);
    const wide = box(12, 12, 780, 776);
    expect(insetsOf(DESK, wide).left).toBe(0);
  });

  it("takes nothing for a hidden card", () => {
    expect(insetsOf(DESK, null)).toEqual(NO_INSETS);
  });

  it("keeps clear of the search and the dock too", () => {
    const reserved = { top: 70, bottom: 76 };
    expect(insetsOf(DESK, null, reserved)).toEqual({ top: 70, right: 0, bottom: 76, left: 0 });
    const card = box(12, 70, 384, 500);
    expect(insetsOf(DESK, card, reserved)).toEqual({ top: 70, right: 0, bottom: 76, left: 396 });
    // A phone's sheet already covers more than the band at the foot.
    const sheet = box(8, 780 - 8 - 300, 374, 300);
    expect(insetsOf(PHONE, sheet, { top: 70, bottom: 0 })).toEqual({
      top: 70,
      right: 0,
      bottom: 308,
      left: 0,
    });
  });

  it("gives up the search's band first in a short frame", () => {
    // 780 less a 420 sheet is 360: with the search's 70 off too, under the share to keep.
    const sheet = box(8, 780 - 420, 374, 412);
    expect(insetsOf(PHONE, sheet, { top: 70, bottom: 0 })).toEqual({
      top: 0,
      right: 0,
      bottom: 420,
      left: 0,
    });
  });
});

describe("freeArea", () => {
  it("centers the visual in what the insets leave", () => {
    const area = freeArea({ top: 0, right: 48, bottom: 0, left: 560 }, 1390, 800);
    expect(area).toEqual({ x: 560 + (1390 - 608) / 2, y: 400, width: 782, height: 800 });
  });
});
