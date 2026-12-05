// Where a viewport's visual should sit: the part of the frame the inspector leaves free.
// On a desktop the inspector is a column down the left, so it takes that column off; on a
// phone it is a sheet across the bottom, so it takes a band off the bottom. Slid away, it
// takes nothing.

/** CSS pixels taken off each edge of the frame. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** A box in the frame's own coordinates, its top left corner at (0, 0). */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The frame's inner size, in CSS pixels. */
export interface FrameSize {
  width: number;
  height: number;
}

const width = (b: Box) => b.right - b.left;
const height = (b: Box) => b.bottom - b.top;

/** An inspector this share of the frame's width or wider is a sheet across its bottom. */
const BAND = 0.6;
/** The visual keeps at least this share of the frame's width and height, or the insets go. */
const KEEP_WIDTH = 0.45;
const KEEP_HEIGHT = 0.4;

/** What the inspector, while open, takes off the frame. Null for one slid away. */
export function insetsOf(frame: FrameSize, inspector: Box | null): Insets {
  const insets = { ...NO_INSETS };
  if (!inspector || width(inspector) === 0 || height(inspector) === 0) return insets;
  if (width(inspector) >= frame.width * BAND) {
    insets.bottom = Math.max(0, frame.height - inspector.top);
  } else {
    insets.left = Math.max(0, inspector.right);
  }
  if (frame.width - insets.left - insets.right < frame.width * KEEP_WIDTH) {
    insets.left = 0;
    insets.right = 0;
  }
  if (frame.height - insets.top - insets.bottom < frame.height * KEEP_HEIGHT) {
    insets.top = 0;
    insets.bottom = 0;
  }
  return insets;
}

/** The free part of a frame `width` by `height`: its center, and its size. */
export function freeArea(insets: Insets, frameWidth: number, frameHeight: number) {
  const w = Math.max(1, frameWidth - insets.left - insets.right);
  const h = Math.max(1, frameHeight - insets.top - insets.bottom);
  return { x: insets.left + w / 2, y: insets.top + h / 2, width: w, height: h };
}
