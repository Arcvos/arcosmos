// The marks drawn on and around a star, shared by the star layer's shaders and map.ts's 2D
// drawing, so they match. Each hugs the star's solid body (map.ts, starLook), not its full
// radius, which includes the halo: among thousands of stars the body is only 0.4 radii, and
// marks drawn at the full radius outsized the stars they marked.

/**
 * The radius, CSS pixels, that a star's marks are drawn around: its solid body, for a star
 * drawn at radius `r` with a body of `body` radii. A star without Gaia G is an open circle of
 * this radius. At least MIN_MARK, so the smallest open circle stays a ring.
 */
export function markRadius(r: number, body: number) {
  return Math.max(r * body, MIN_MARK);
}

export const MIN_MARK = 1.6;

/**
 * The rings, as CSS pixels beyond the mark radius: the dashed ring of a star whose distance is
 * uncertain, the ring of a planet host, and the ring around the picked or hovered star. Each
 * sits just clear of the one inside it.
 */
export const RING = {
  uncertain: 1.5,
  host: 3,
  picked: 5,
};

/** The width, CSS pixels, of a star's open circle (no Gaia G). */
export const HOLLOW_WIDTH = 1.3;
