// The H-R diagram in words, for a lab's description of it (InWords.tsx): where the stars lie,
// color by color, as their crowding shows it. No group is named and nothing is counted here.
import { crowding } from "#/components/apps/viewport/density";
import type { Plotted } from "./plot";
import { absoluteGOfRadius, RADIUS_LINES } from "./scales";

/** The colors the diagram is described at: BP - RP, a half magnitude to a row. */
const COLORS = Array.from({ length: 12 }, (_, i) => -0.5 + i * 0.5);
/** The absolute G it's split at, most luminous first. */
const FROM_G = -3;
const TO_G = 20;
const MAGNITUDES = Array.from({ length: TO_G - FROM_G + 1 }, (_, i) => FROM_G + i);

/** A signed number as it's read out. */
export const signed = (value: number, digits: number) =>
  value
    .toFixed(digits)
    .replace(/^-(0(\.0*)?)$/, "$1")
    .replace("-", "−");

/** Where the shown stars lie: the runs of absolute G that hold stars, for each color. */
export function starRows(p: Plotted, mask: Uint8Array): { color: string; where: string }[] {
  const rows = COLORS.map(() => MAGNITUDES.slice(1).map(() => 0));
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const row = Math.floor((p.bpRp[i] - COLORS[0]) / 0.5);
    const column = Math.floor(p.absoluteG[i] - FROM_G);
    if (row >= 0 && row < rows.length && column >= 0 && column < TO_G - FROM_G) rows[row][column]++;
  }
  // The steps follow the crowding as the eye does: by shares of the fullest place, so a sparse
  // diagram has its crowded parts too.
  const most = Math.max(0, ...rows.flat());
  const step = Math.max(2, Math.cbrt(most));
  const edges = MAGNITUDES.map((m) => signed(m, 0));
  return rows.flatMap((counts, i) => {
    const where = crowding(counts, edges, [step, step ** 2 * 0.6, step ** 3 * 0.35]);
    return where
      ? [{ color: `${signed(COLORS[i], 1)} to ${signed(COLORS[i] + 0.5, 1)}`, where }]
      : [];
  });
}

/** The absolute G of each line of constant radius, at a few colors, smallest radius first. */
export const RADIUS_COLORS = [0, 1, 2, 3];
export function radiusRows(): string[][] {
  return RADIUS_LINES.map(({ radius, label }) => [
    label,
    ...RADIUS_COLORS.map((c) => signed(absoluteGOfRadius(c, radius), 1)),
  ]);
}
