// The batch resolver's input and output: a pasted list in, a table out as CSV, TSV or
// JSON. Values are written as the API returned them, never rounded.
import type { CatalogInfo } from "api/rpc";
import { rowStatus, type Row } from "./types";

/** The most lines the app resolves at once: five calls of POST /objects/resolve. */
export const MAX_LINES = 500;

/** One non-blank line of the list. */
export interface ListLine {
  line: number;
  query: string;
}

/** The list's non-blank lines, trimmed, with their line numbers (from 1). */
export function parseList(text: string): ListLine[] {
  return text.split(/\r\n|\r|\n/).flatMap((raw, i) => {
    const query = raw.trim();
    return query ? [{ line: i + 1, query }] : [];
  });
}

/** `items` in consecutive groups of at most `size`. */
export function chunk<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let i = 0; i < items.length; i += size) groups.push(items.slice(i, i + size));
  return groups;
}

// --- Export ----------------------------------------------------------------------------

export const COLUMNS = [
  "line",
  "query",
  "status",
  "object_id",
  "canonical_name",
  "object_type",
  "ra_deg",
  "dec_deg",
  "frame",
  "epoch",
  "position_error_major",
  "position_error_minor",
  "position_error_angle_deg",
  "position_error_unit",
  "position_catalog",
  "position_release",
  "position_reference",
  "matched_identifier",
  "match",
  "confidence",
  "matched_in",
  "note",
] as const;

type Column = (typeof COLUMNS)[number];
type Cell = string | number | null;

/** A row as one flat record, a column each. */
export function flatten(row: Row): Record<Column, Cell> {
  const cells = Object.fromEntries(COLUMNS.map((c) => [c, null])) as Record<Column, Cell>;
  cells.line = row.line;
  cells.query = row.query;
  cells.status = rowStatus(row);

  const entry = row.entry;
  if (!entry) {
    cells.note = row.error?.message ?? null;
    return cells;
  }
  switch (entry.status) {
    case "resolved": {
      cells.object_id = entry.object.id;
      cells.canonical_name = entry.object.canonical_name;
      cells.object_type = entry.object.object_type;
      const p = entry.position;
      if (p) {
        cells.ra_deg = p.ra;
        cells.dec_deg = p.dec;
        cells.frame = p.frame;
        cells.epoch = p.epoch;
        cells.position_error_major = p.uncertainty?.major ?? null;
        cells.position_error_minor = p.uncertainty?.minor ?? null;
        cells.position_error_angle_deg = p.uncertainty?.angle_deg ?? null;
        cells.position_error_unit = p.uncertainty?.unit ?? null;
        cells.position_catalog = p.source?.catalog ?? null;
        cells.position_release = p.source?.release ?? null;
        cells.position_reference = p.reference?.bibcode ?? p.reference?.label ?? null;
      }
      const r = entry.resolution;
      if (row.chosen) {
        cells.matched_identifier = row.chosen.candidate.matched_identifier;
        cells.match = "chosen";
        cells.confidence = row.chosen.candidate.confidence;
        cells.note = `Chosen from ${row.chosen.from.candidates.length} candidates`;
      } else if (r.method === "identifier") {
        cells.matched_identifier = r.matched_identifier;
        cells.match = r.match;
        cells.confidence = r.confidence;
        cells.matched_in = r.source_catalog;
      } else {
        cells.match = "object_id";
      }
      break;
    }
    case "ambiguous":
      cells.note = `${entry.candidates.length} candidates: ${entry.candidates
        .map((c) => `${c.canonical_name} (${c.id})`)
        .join("; ")}`;
      break;
    case "not_found":
      cells.note = entry.suggestions?.length
        ? `${entry.message} Did you mean: ${entry.suggestions
            .map((s) => `${s.canonical_name} (${s.id})`)
            .join("; ")}`
        : entry.message;
      break;
    case "invalid":
      cells.note = entry.message;
      break;
  }
  return cells;
}

/**
 * A text cell as a spreadsheet will take it. Text starting with = + - or @ would be read as
 * a formula, so it gets a leading apostrophe; a pasted list could otherwise carry one.
 * Numbers are written as they are.
 */
function spreadsheetText(value: string) {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function csvCell(value: Cell) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = spreadsheetText(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The rows as CSV (RFC 4180), with a header row. */
export function toCsv(rows: Row[]) {
  const lines = rows.map((row) => {
    const cells = flatten(row);
    return COLUMNS.map((c) => csvCell(cells[c])).join(",");
  });
  return `${[COLUMNS.join(","), ...lines].join("\r\n")}\r\n`;
}

function tsvCell(value: Cell) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  return spreadsheetText(value).replace(/[\t\r\n]+/g, " ");
}

/** The rows as tab-separated text with a header row, to paste into a spreadsheet. */
export function toTsv(rows: Row[]) {
  const lines = rows.map((row) => {
    const cells = flatten(row);
    return COLUMNS.map((c) => tsvCell(cells[c])).join("\t");
  });
  return [COLUMNS.join("\t"), ...lines].join("\n");
}

/**
 * The rows as JSON: each line's entry as the API returned it, with its line number, and
 * the catalogs the results draw on, so their licenses and citations travel with the data.
 */
export function toJson(rows: Row[], catalogs: CatalogInfo[], generatedAt: string) {
  const results = rows.map((row) => {
    if (!row.entry) return { line: row.line, query: row.query, status: "error", error: row.error };
    if (row.chosen) {
      // The entry resolves the chosen candidate's id; the query stays the line as written.
      return {
        line: row.line,
        ...row.entry,
        query: row.query,
        chosen_from: row.chosen.from.candidates,
      };
    }
    return { line: row.line, ...row.entry };
  });
  return JSON.stringify(
    { generated_at: generatedAt, endpoint: "POST /api/v1/objects/resolve", catalogs, results },
    null,
    2,
  );
}
