// The selected stars as a CSV file, for a lab report or a spreadsheet: what the diagram
// holds for each, which is GET /stars/all's columns. Those are float32, so each is written
// with the fewest digits that give the same float32 back, not padded out to a double's.
import { designationOfRow } from "#/components/apps/neighborhood/allStars";
import type { Box, Plotted } from "./plot";

/** A float32 as text: the fewest digits that read back as the same float32. Empty for NaN. */
export function float32Text(value: number) {
  if (!Number.isFinite(value)) return "";
  for (let digits = 1; digits <= 9; digits++) {
    const text = Number(value.toPrecision(digits));
    if (Math.fround(text) === value) return String(text);
  }
  return String(value);
}

/** A text cell: quoted where it must be, and kept from being read as a formula. */
function textCell(value: string) {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const CSV_COLUMNS = [
  "catalog",
  "record",
  "name",
  "designation",
  "bp_rp",
  "absolute_g_mag",
  "placed_from_hipparcos",
  "distance_pc",
  "parallax_over_error",
  "planet_count",
];

/**
 * The shown stars inside a box as CSV (RFC 4180), one row each, in the table's order.
 * `bp_rp` and `absolute_g_mag` are as plotted: for a star placed from CNS5's Hipparcos
 * values (`placed_from_hipparcos`), the converted color and the G from Hipparcos.
 */
export function selectionCsv(p: Plotted, mask: Uint8Array, box: Box) {
  const lines = [CSV_COLUMNS.join(",")];
  for (let i = 0; i < p.count; i++) {
    if (!mask[i]) continue;
    const x = p.bpRp[i];
    const y = p.absoluteG[i];
    if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
    const row = p.rows[i];
    lines.push(
      [
        p.all.catalogNames[p.all.catalog[row]],
        String(p.all.record[row]),
        textCell(p.all.name.get(row) ?? ""),
        textCell(designationOfRow(p.all, row)),
        float32Text(x),
        float32Text(y),
        p.converted[i] === 1 ? "true" : "false",
        float32Text(Math.fround(p.distance[i])),
        float32Text(p.parallaxOverError[i]),
        String(p.all.planets[row]),
      ].join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

/** Saves `text` as a file. */
export function saveFile(text: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
