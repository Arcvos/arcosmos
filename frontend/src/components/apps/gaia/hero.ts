// How a picked star's portrait is framed on its card: large, its middle near the foot of the
// card's top, where it fades into the card, or whole, in a phone's thumbnail. The renderer
// draws a star's radius as a share of the height it's given (portrait/renderer.ts, RADIUS), so
// the card gives it a height past its own box, as negative insets.
import type { Portrait } from "#/components/apps/portrait/portrait";
import type { SizeClass } from "#/components/apps/portrait/spectral";
import type { Insets } from "#/components/apps/viewport/insets";

/** The box's height on the card, CSS pixels. In a short window it's less, and all of it scales. */
const FULL = 188;
/** A box narrower than this is a phone's thumbnail, CSS pixels. */
const THUMBNAIL = 200;

/**
 * The height each size of star is drawn in on the card, CSS pixels: a red dwarf's radius is
 * then about 100, the Sun's 110 and a hypergiant's 145, so a giant still looks like one
 * beside a dwarf, but a dwarf isn't a speck.
 */
const DRAWN_IN: Record<SizeClass, number> = {
  white_dwarf: 560,
  brown_dwarf: 580,
  subdwarf: 600,
  dwarf: 540,
  subgiant: 460,
  giant: 400,
  bright_giant: 370,
  supergiant: 340,
  hypergiant: 325,
  wolf_rayet: 600,
};
/** How far down the box a single star's middle is, as a share of its height. */
const MIDDLE = 0.86;
/** What's drawn whole instead, above the fade: a pair's orbit, a pulsar's beams, a disk. */
const WHOLE = { height: 225, middle: 0.49 };
/** A thumbnail's height, as a share of the card's: the width then limits a large star. */
const THUMBNAIL_SHARE = 0.4;

/** The insets that frame a portrait in a box `width` by `height`, CSS pixels. */
export function heroInsets(portrait: Portrait, width: number, height: number): Insets {
  const single = portrait.kind === "stars" && portrait.stars.length === 1;
  const small = width < THUMBNAIL;
  const scale = Math.min(1, height / FULL);
  const drawnIn = single
    ? DRAWN_IN[portrait.stars[0].size] * (small ? THUMBNAIL_SHARE : scale)
    : small
      ? height
      : WHOLE.height * scale;
  const middle = height * (small ? 0.5 : single ? MIDDLE : WHOLE.middle);
  return {
    top: middle - drawnIn / 2,
    bottom: height - middle - drawnIn / 2,
    left: 0,
    right: 0,
  };
}
