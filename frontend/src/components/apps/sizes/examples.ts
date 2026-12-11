import type { PairExample } from "./SizesView";

/** Pairs that show what the comparison does, from a few times to thousands of times. */
export const SIZE_EXAMPLES: PairExample[] = [
  { a: "Proxima Centauri", b: "Sun", shows: "A red dwarf, about a seventh of the Sun" },
  { a: "Sun", b: "Sirius", shows: "The brightest star in the night sky" },
  { a: "Sun", b: "Aldebaran", shows: "A red giant" },
  { a: "Rigel", b: "Betelgeuse", shows: "Orion's two brightest stars" },
  { a: "Proxima Centauri", b: "Antares", shows: "Thousands of times wider" },
  { a: "Earth", b: "Sun", shows: "The Sun is about 109 Earths wide" },
  { a: "Jupiter", b: "TRAPPIST-1", shows: "A star hardly wider than Jupiter" },
  { a: "TRAPPIST-1 e", b: "Earth", shows: "An Earth-sized planet of another star" },
  { a: "HAT-P-67 b", b: "Proxima Centauri", shows: "A planet wider than a star" },
  { a: "Kepler-37 b", b: "TRAPPIST-1 e", shows: "A planet a little larger than the Moon" },
];

/** The pair the app opens on without a query. */
export const DEFAULT_PAIR = { a: "Sun", b: "Betelgeuse" };

/**
 * The default pair's page, where the app opens: /apps/sizes without a query moves here (301),
 * and every link to the app leads here, so the app and the pair share one address. Its key is
 * written out rather than looked up, since the page itself moves to the pair's own key (301)
 * if the API ever names a side differently.
 */
export const SIZES_HOME = { to: "/compare/$pair", params: { pair: "sun-vs-betelgeuse" } } as const;
