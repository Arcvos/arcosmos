// The rings drawn around a star, as CSS pixels beyond its radius: the dashed ring of one
// whose distance is uncertain, the ring of a planet host, and the ring around the picked or
// hovered star. Shared by the star layer's shaders and map.ts's 2D drawing, so they match.
// Tight, so they hug the star's solid body, each just clear of the one inside it.
export const RING = {
  uncertain: 1.5,
  host: 3,
  picked: 5.5,
};
