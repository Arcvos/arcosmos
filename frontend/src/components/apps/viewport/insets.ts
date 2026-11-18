// Where a viewport's visual should sit: the part of the frame its panels leave free. A
// panel spanning most of the frame's width (on a phone) takes a band off the top or the
// bottom; a narrower one that's tall enough (on a desktop) takes a column off the left. The
// controls take a strip off the right where they reach below the top band.

/** CSS pixels taken off each edge of the frame. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** A box on the page, as getBoundingClientRect gives it. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const width = (b: Box) => b.right - b.left;
const height = (b: Box) => b.bottom - b.top;

/** A panel this share of the frame's width or wider is a band across it. */
const BAND = 0.6;
/**
 * A narrower panel this share of the frame's height or taller is a column beside the
 * visual: an open panel is, a panel hidden to its pill (about 5%) isn't.
 */
const COLUMN = 0.15;
/** The visual keeps at least this share of the frame's width and height, or the insets go. */
const KEEP_WIDTH = 0.45;
const KEEP_HEIGHT = 0.4;

export function insetsOf(
  frame: Box,
  panels: { top: Box | null; bottom: Box | null },
  controls: Box | null,
): Insets {
  const insets = { ...NO_INSETS };
  const fw = width(frame);
  const fh = height(frame);
  for (const [panel, edge] of [
    [panels.top, "top"],
    [panels.bottom, "bottom"],
  ] as const) {
    if (!panel || width(panel) === 0 || height(panel) === 0) continue;
    if (width(panel) >= fw * BAND) {
      if (edge === "top") insets.top = Math.max(insets.top, panel.bottom - frame.top);
      else insets.bottom = Math.max(insets.bottom, frame.bottom - panel.top);
    } else if (height(panel) >= fh * COLUMN) {
      insets.left = Math.max(insets.left, panel.right - frame.left);
    }
  }
  if (controls && controls.bottom - frame.top > insets.top) {
    insets.right = frame.right - controls.left;
  }
  if (fw - insets.left - insets.right < fw * KEEP_WIDTH) {
    insets.left = 0;
    insets.right = 0;
  }
  if (fh - insets.top - insets.bottom < fh * KEEP_HEIGHT) {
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
