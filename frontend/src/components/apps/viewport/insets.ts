// Where a viewport's visual should sit: the part of the frame the interface leaves free.
// On a desktop the card is a column down the left, so it takes that column off; on a phone it
// is a sheet across the bottom, so it takes a band off the bottom. Hidden, it takes nothing.
// A visual beside the card, not under it, also keeps clear of the search and the dock.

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

/** A card this share of the frame's width or wider is a sheet across its bottom. */
const BAND = 0.6;
/** The visual keeps at least this share of the frame's width and height, or the insets go. */
const KEEP_WIDTH = 0.45;
const KEEP_HEIGHT = 0.4;

/**
 * What the card, while it shows (null while it's hidden), and the bands reserved at the top
 * and bottom for the search and the dock take off the frame.
 */
export function insetsOf(
  frame: FrameSize,
  card: Box | null,
  reserved: { top: number; bottom: number } = { top: 0, bottom: 0 },
): Insets {
  const insets = { ...NO_INSETS, ...reserved };
  if (card && width(card) > 0 && height(card) > 0) {
    if (width(card) >= frame.width * BAND) {
      insets.bottom = Math.max(insets.bottom, frame.height - card.top);
    } else {
      insets.left = Math.max(0, card.right);
    }
  }
  if (frame.width - insets.left - insets.right < frame.width * KEEP_WIDTH) {
    insets.left = 0;
    insets.right = 0;
  }
  // In a short frame the band at the top goes first: the search covers little.
  const short = () => frame.height - insets.top - insets.bottom < frame.height * KEEP_HEIGHT;
  if (short()) insets.top = 0;
  if (short()) insets.bottom = 0;
  return insets;
}

/** The free part of a frame `width` by `height`: its center, and its size. */
export function freeArea(insets: Insets, frameWidth: number, frameHeight: number) {
  const w = Math.max(1, frameWidth - insets.left - insets.right);
  const h = Math.max(1, frameHeight - insets.top - insets.bottom);
  return { x: insets.left + w / 2, y: insets.top + h / 2, width: w, height: h };
}
