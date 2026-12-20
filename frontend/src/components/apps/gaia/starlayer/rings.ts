// The ring map.ts draws around the picked or hovered star. It hugs the star's solid body
// (map.ts, starLook), not its full radius, which includes the halo: among thousands of stars the
// body is only 0.4 radii, and a ring drawn at the full radius outsized the star it marked.

/**
 * The radius, CSS pixels, that a star's ring and name are placed around: its solid body, for a
 * star drawn at radius `r` with a body of `body` radii. At least MIN_MARK.
 */
export function markRadius(r: number, body: number) {
  return Math.max(r * body, MIN_MARK);
}

const MIN_MARK = 1.6;

/** How far beyond the mark radius the ring is drawn, CSS pixels. */
export const PICK_RING = 5;
