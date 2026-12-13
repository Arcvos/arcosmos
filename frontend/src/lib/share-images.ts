// The pictures a shared link previews with (Open Graph and Twitter cards), in public/share/.
// scripts/build-share-images.mjs renders them from the running site: each app's own visual
// with its name beside it, and the home page's hero for the site. A page with none of its
// own previews with the site's.
//
// Link previews are cached by address for days or weeks, so an image redrawn to say
// something else should take a new file name.
//
// A size comparison's page has a picture of its own (public/share/compare/), listed in
// comparison-images.json, which the script writes as it renders them (--pairs).

import COMPARISON_IMAGES from "./comparison-images.json";

export interface ShareImage {
  /** The image's path on the site. */
  src: string;
  /** What the picture shows, for a reader who can't see it. */
  alt: string;
}

/** Every share image is this size, the one Open Graph asks for. */
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;

export const SHARE_IMAGES = {
  site: {
    src: "/share/home.jpg",
    alt: "The Arcosmos wordmark and the words One API for astronomical data, over a black hole and its glowing disk.",
  },
  lookup: {
    src: "/share/lookup.jpg",
    alt: "Rigel drawn as a blue-white star, beside the words Object lookup: any star, exoplanet or galaxy, by name.",
  },
  sizes: {
    src: "/share/sizes.jpg",
    alt: "The Sun, a point of light, beside Arcturus at 25 times its radius, with the words Star size comparison: any two stars or planets, to scale.",
  },
  neighborhood: {
    src: "/share/neighborhood.jpg",
    alt: "A 3D map of the stars around the Sun, Sirius, Procyon and Altair among them, with the words Stellar neighborhood.",
  },
  hr: {
    src: "/share/hr.jpg",
    alt: "A Hertzsprung–Russell diagram of hundreds of thousands of stars: the main sequence, the giants, the white dwarfs and the named supergiants.",
  },
  system: {
    src: "/share/system.jpg",
    alt: "TRAPPIST-1's seven planets on their orbits around their star, with the words System viewer.",
  },
  habitableZone: {
    src: "/share/habitable-zone.jpg",
    alt: "A chart of thousands of exoplanets by the starlight each receives and its star's temperature, with the habitable zone as a slanting green band and Venus, Earth and Mars marked, beside the words Habitable zone chart.",
  },
  constellations: {
    src: "/share/constellations.jpg",
    alt: "Orion's stars joined into its figure, Betelgeuse and Rigel named, with the words Constellations.",
  },
  nearestStars: {
    src: "/share/nearest-stars.jpg",
    alt: "A 3D map of the stars around the Sun, with the words The nearest stars.",
  },
  largestStars: {
    src: "/share/largest-stars.jpg",
    alt: "The Sun, a point of light, beside Betelgeuse at hundreds of times its radius, with the words The largest stars.",
  },
  brightestStars: {
    src: "/share/brightest-stars.jpg",
    alt: "Orion's stars joined into its figure, Betelgeuse and Rigel among them, with the words The brightest stars.",
  },
} satisfies Record<string, ShareImage>;

/** Each app's image, by the app's path. Gaia's waits for its field to reach production. */
const APP_IMAGES: Record<string, ShareImage> = {
  "/apps/lookup": SHARE_IMAGES.lookup,
  "/apps/sizes": SHARE_IMAGES.sizes,
  "/apps/neighborhood": SHARE_IMAGES.neighborhood,
  "/apps/hr": SHARE_IMAGES.hr,
  "/apps/system": SHARE_IMAGES.system,
  "/apps/habitable-zone": SHARE_IMAGES.habitableZone,
  "/apps/constellations": SHARE_IMAGES.constellations,
};

/** The image an app's pages preview with: its own, else the site's. */
export function appImage(to: string): ShareImage {
  return APP_IMAGES[to] ?? SHARE_IMAGES.site;
}

/**
 * The license the comparisons' pictures are offered under (decided by the user on
 * 2026-12-12, LICENSING.md): reuse them with credit to Arcosmos and a link to the page.
 */
export const COMPARISON_IMAGE_LICENSE = {
  name: "CC BY 4.0",
  url: "https://creativecommons.org/licenses/by/4.0/",
} as const;

/** A comparison's picture as the script recorded it: its file, and the words drawn on it. */
interface ComparisonImageEntry {
  src: string;
  /** The pair, as its page names it: "Sun vs Antares". */
  title: string;
  /** The page's sentence it was drawn with: "Antares is about 680 times as wide as the Sun." */
  sentence: string;
}

const COMPARISONS: Record<string, ComparisonImageEntry | undefined> = COMPARISON_IMAGES;

/**
 * A comparison's own picture, by the comparison's canonical key, while it says what the page
 * says: drawn with the same sentence, so a radius that has changed since never shows its old
 * ratio. Null when there's none, or it's out of date.
 */
export function comparisonImage(key: string, sentence: string): ShareImage | null {
  const entry = COMPARISONS[key];
  if (!entry || entry.sentence !== sentence) return null;
  return { src: entry.src, alt: `${entry.title}, drawn to scale. ${entry.sentence}` };
}

/** A comparison's picture's path, by its canonical key, whatever it says (the sitemap's). */
export function comparisonImageSrc(key: string): string | null {
  return COMPARISONS[key]?.src ?? null;
}
