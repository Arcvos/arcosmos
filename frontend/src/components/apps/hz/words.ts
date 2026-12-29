// The habitable zone chart in words: a place on it, where that is against the band, and where
// the planets and the band lie. For the keys' cursor (HzChart) and for a lab's description of
// the drawing (InWords.tsx).
import { roundToSignificant } from "@arcosmos/astronomy";
import { crowding } from "#/components/apps/viewport/density";
import { BAND_TEMPERATURES, bandEdges, type BandEdges, type Plotted } from "./chart";

/** A starlight, given as the chart holds it (log10), as someone reads it off the axis. */
export const starlightText = (x: number) => roundToSignificant(10 ** x, 2);

export const kelvins = (t: number) => Math.round(t).toLocaleString("en-US");

export const placeInWords = (x: number, y: number) =>
  `${starlightText(x)} times Earth's starlight, a star of ${kelvins(y)} K`;

/** The band's edges at a temperature, between the ones it's drawn through; null past its ends. */
export function edgesAt(band: BandEdges, temperature: number) {
  const first = BAND_TEMPERATURES[0];
  const at = (temperature - first) / (BAND_TEMPERATURES[1] - first);
  if (at < 0 || at > BAND_TEMPERATURES.length - 1) return null;
  const i = Math.min(Math.floor(at), BAND_TEMPERATURES.length - 2);
  const mix = (edge: readonly number[]) => edge[i] + (edge[i + 1] - edge[i]) * (at - i);
  return {
    recentVenus: mix(band.recentVenus),
    runawayGreenhouse: mix(band.runawayGreenhouse),
    maximumGreenhouse: mix(band.maximumGreenhouse),
    earlyMars: mix(band.earlyMars),
  };
}

/** Where a place is against the band, as it's seen: in it, or to one side. */
export function bandInWords(x: number, y: number, band: BandEdges) {
  const edges = edgesAt(band, y);
  if (!edges) return y < BAND_TEMPERATURES[0] ? "below the band's end" : "above the band's end";
  const s = 10 ** x;
  if (s > edges.recentVenus) return "left of the band";
  if (s < edges.earlyMars) return "right of the band";
  if (s > edges.runawayGreenhouse) return "in the wider band, left of the inner one";
  if (s < edges.maximumGreenhouse) return "in the wider band, right of the inner one";
  return "in the inner band";
}

/**
 * The temperatures the band is described at. A student reads it between these, as one does
 * between the axis's marks: no step's question is about one of them.
 */
const DESCRIBED = [7200, 6500, 5500, 4500, 3500, 2600];

/** The band's four edges at a few temperatures, hottest first, to two digits. */
export function bandRows(): { temperature: string; inner: string; wider: string }[] {
  const band = bandEdges(1);
  return DESCRIBED.map((t) => {
    const e = edgesAt(band, t)!;
    const two = (v: number) => roundToSignificant(v, 2);
    return {
      temperature: `${kelvins(t)} K`,
      inner: `${two(e.runawayGreenhouse)} to ${two(e.maximumGreenhouse)}`,
      wider: `${two(e.recentVenus)} to ${two(e.earlyMars)}`,
    };
  });
}

/** Where the starlights are split, most first, times Earth's. */
const STARLIGHTS = [1e6, 1000, 100, 30, 10, 5, 3, 2, 1.5, 1, 0.7, 0.5, 0.3, 0.2, 0.1, 0.03, 1e-6];
/** And the stars' temperatures, hottest first. */
const TEMPERATURES = [1e6, 7500, 6500, 6000, 5500, 5000, 4500, 4000, 3500, 3000, 2600, 0];

/** Where the shown planets lie, by their star's temperature. */
export function planetRows(p: Plotted, mask: Uint8Array): { temperature: string; where: string }[] {
  const rows = TEMPERATURES.slice(1).map(() => STARLIGHTS.slice(1).map(() => 0));
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const row = TEMPERATURES.findIndex((t) => p.y[i] >= t) - 1;
    const column = STARLIGHTS.findIndex((s) => 10 ** p.x[i] >= s) - 1;
    if (row >= 0 && column >= 0) rows[row][column]++;
  }
  const edges = STARLIGHTS.map((s, i) =>
    i === 0 ? "the most" : i === STARLIGHTS.length - 1 ? "the least" : s.toLocaleString("en-US"),
  );
  return rows.flatMap((counts, i) => {
    const where = crowding(counts, edges, [3, 15, 60]);
    if (!where) return [];
    const [hot, cool] = [TEMPERATURES[i], TEMPERATURES[i + 1]];
    const temperature =
      i === 0
        ? `Over ${kelvins(cool)} K`
        : cool === 0
          ? `Under ${kelvins(hot)} K`
          : `${kelvins(cool)} to ${kelvins(hot)} K`;
    return [{ temperature, where }];
  });
}
