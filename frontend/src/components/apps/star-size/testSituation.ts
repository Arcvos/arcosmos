// The star size instrument's situation, made by hand for the tests of its lab interface and of
// the labs that use it: the values the API gave on 2026-12-20, and Aldebaran's on 2026-12-28, at
// Richichi & Roccatagliata 2005's width.
import type { Situation, StarFacts } from "./lab";
import { eclipticLatitude, fadeMs, moonRate, type Measured } from "./moon";
import { SAME_DISTANCE } from "./rows";

const star = (
  name: string,
  mas: [number, number],
  ly: [number, number],
  suns: [number, number],
): StarFacts => ({
  name,
  mas: { value: mas[0], error: mas[1] },
  ly: { value: ly[0], error: ly[1] },
  suns: { value: suns[0], error: suns[1] },
});

const width = (
  year: number,
  mas: number,
  error: number,
  basis: string,
  bibcode: string,
): Measured => ({
  year,
  mas,
  error,
  basis,
  bibcode,
});

/**
 * Aldebaran's limb-darkened widths as JMDC gives them, that the API's rules keep: published,
 * with an error. Left out are one without a paper (20 ± 0.7 mas, by the Moon) and one whose
 * row holds its uniform disk's 19.689 mas beside 12.21 (1991AJ....101.2207M).
 */
export const ALDEBARAN_WIDTHS = {
  moon: [
    width(1979, 20.9, 2.2, "lunar occultation, 746nm", "1979ApJ...228L.111B"),
    width(1979, 23, 4, "lunar occultation, 469nm", "1979MNRAS.187..753B"),
    width(1980, 19.9, 0.3, "lunar occultation, various", "1980AJ.....85.1262E"),
    width(1981, 18.3, 3.7, "lunar occultation, R", "1981AJ.....86.1277E"),
    width(1984, 20.45, 0.3, "lunar occultation, 550nm", "1984AJ.....89..424W"),
  ],
  telescopes: [
    width(1983, 20.7, 0.4, "optical interferometry, 2.2 µm", "1983ApJ...268..309D"),
    width(1987, 20.21, 0.29, "optical interferometry, 2.2 µm", "1987A&A...188..114D"),
    width(2003, 21.099, 0.211, "optical interferometry, 800nm", "2003AJ....126.2502M"),
  ],
};

/** Each star's place on the sky, in degrees, as the API gives it. */
const PLACES = {
  Arcturus: [213.9153, 19.18241],
  Aldebaran: [68.98000194, 16.50976158],
  Sirius: [101.28715533, -16.71611586],
  Rigel: [78.63446707, -8.20163837],
  Betelgeuse: [88.79293899, 7.407064],
} as const;

/** The page with every star drawn, and `stars` changed in it. */
export function shownSituation(stars: Partial<Situation["stars"]> = {}): Situation {
  return {
    stars: {
      Arcturus: star("Arcturus", [20.95, 0.2], [36.717, 0.223], [25.357, 0.287]),
      Aldebaran: star("Aldebaran", [20.58, 0.03], [66.645, 1.06], [45.212, 0.71]),
      Sirius: star("Sirius", [5.993, 0.108], [8.601, 0.005], [1.6992, 0.031]),
      Rigel: star("Rigel", [2.606, 0.009], [862.8, 77], [74.124, 6.6]),
      Betelgeuse: star("Betelgeuse", [42.49, 0.06], [562.34, 38.8], [787.7, 54.3]),
      ...stars,
    },
    same: SAME_DISTANCE,
    ecliptic: {
      Arcturus: eclipticLatitude(...PLACES.Arcturus),
      Aldebaran: eclipticLatitude(...PLACES.Aldebaran),
      Sirius: eclipticLatitude(...PLACES.Sirius),
      Rigel: eclipticLatitude(...PLACES.Rigel),
      Betelgeuse: eclipticLatitude(...PLACES.Betelgeuse),
    },
    moon: {
      star: "Aldebaran",
      rate: moonRate(),
      measured: ALDEBARAN_WIDTHS.moon[4],
      fade: fadeMs(20.45),
      widths: ALDEBARAN_WIDTHS,
    },
  };
}
