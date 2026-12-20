// What the map's names remember from frame to frame. The map names the picked, hovered and
// measured stars, placed even where nothing is free, then the landmarks (landmarks.ts) where
// there's room; map.ts places and draws them (drawStarLabels).
//
// Each name takes the first spot beside its star that overlaps no name placed before it.
// A name already showing tries its own spot first and goes before new ones of its rank, so
// names don't trade places as the view moves. Each fades in over FADE_MS and out the same,
// rather than popping.

/** How long a name takes to fade in, or out, ms. */
export const FADE_MS = 180;

/** A name on the map, across the frames it fades in, shows and fades out. */
export interface ShownLabel {
  /** How much of it shows, 0 to 1. */
  alpha: number;
  /** What it's fading to: 1 while it has room, 0 once it hasn't or isn't wanted. */
  target: number;
  /** The spot beside its star it took (map.ts, labelSpots), kept while it can be. */
  spot: number;
  /** Where it was drawn this frame, and how much its rank lets it show (the grid's fade). */
  text: string;
  x: number;
  y: number;
  weight: number;
}

/** What the map's names remember from frame to frame. StarMap keeps one per search. */
export interface LabelState {
  shown: Map<string, ShownLabel>;
  /** When the last frame was drawn, ms (performance.now()). */
  time: number;
}

export function labelState(): LabelState {
  return { shown: new Map(), time: 0 };
}
