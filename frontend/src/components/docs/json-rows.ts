// A JSON value as the lines JSON.stringify(value, null, 2) writes, with the arrays and objects
// that are folded written on one line each, as an editor folds them. JsonTree.tsx draws them.

/** Where a value sits in the whole: the keys and indexes leading to it, and [] for all of it. */
export type JsonPath = readonly (string | number)[];

export interface JsonRow {
  /** Unique among the rows, and the same whatever is folded: the value's path, as text. */
  id: string;
  path: JsonPath;
  /** How deep it sits: 0 for the whole. */
  depth: number;
  /** Its key, where it is in an object. */
  name: string | null;
  /**
   * - `value`: a string, a number, true, false, null, or an empty array or object;
   * - `open`: the line an array or object starts on, its contents on the lines after it;
   * - `folded`: a whole array or object on one line;
   * - `close`: the bracket that ends an open one.
   */
  kind: "value" | "open" | "folded" | "close";
  value: unknown;
  /** Whether a comma follows it. */
  comma: boolean;
}

/** An array or object with something in it, which can be folded. */
export function isFoldable(value: unknown): value is object {
  return typeof value === "object" && value !== null && Object.keys(value).length > 0;
}

/** A path as text, for a set of the open ones: JSON, so no key can pass for two. */
export function pathId(path: JsonPath) {
  return JSON.stringify(path);
}

/** The lines of a value, given which of its arrays and objects are open. */
export function jsonRows(value: unknown, isOpen: (id: string) => boolean): JsonRow[] {
  const rows: JsonRow[] = [];
  function add(value: unknown, path: JsonPath, name: string | null, comma: boolean) {
    const id = pathId(path);
    const row = { id, path, depth: path.length, name, value, comma };
    if (!isFoldable(value)) {
      rows.push({ ...row, kind: "value" });
    } else if (!isOpen(id)) {
      rows.push({ ...row, kind: "folded" });
    } else {
      rows.push({ ...row, kind: "open", comma: false });
      const array = Array.isArray(value);
      const entries = Object.entries(value);
      entries.forEach(([key, item], i) =>
        add(item, [...path, array ? i : key], array ? null : key, i < entries.length - 1),
      );
      rows.push({ ...row, id: `${id}/`, kind: "close" });
    }
  }
  add(value, [], null, false);
  return rows;
}

/** Every array and object in a value that can be folded. */
export function foldableIds(value: unknown, path: JsonPath = []): string[] {
  if (!isFoldable(value)) return [];
  const array = Array.isArray(value);
  return [
    pathId(path),
    ...Object.entries(value).flatMap(([key, item]) =>
      foldableIds(item, [...path, array ? Number(key) : key]),
    ),
  ];
}

/** How many of an object's values its folded line shows. */
const PREVIEWED = 3;

/**
 * What a folded object's line shows of it: its first few plain values, which say which one it is
 * ("quantity": "parallax", "value": 768.0665, "unit": "mas"), and whether it holds more.
 */
export function previewOf(value: object): { shown: [string, unknown][]; more: boolean } {
  const entries = Object.entries(value);
  const shown = entries
    .filter(([, item]) => typeof item !== "object" || item === null)
    .slice(0, PREVIEWED);
  return { shown, more: shown.length < entries.length };
}

/** The most lines a value may take and still be shown whole at first. */
const SHORT = 120;
/** The most items an array may have and still be open at first, each item on a line. */
const FEW = 10;

/**
 * What of an API answer is open at first. A short one is, whole, as an error is. Of a long one,
 * `data` and `metadata` are, and in them the arrays of a few items and those `keys` names, each
 * item folded to a line. So a star's answer opens on its measurements, one to a line, rather
 * than on the hundreds of lines its other names take.
 */
export function openAtFirst(value: unknown, keys: readonly string[] = []): Set<string> {
  const all = foldableIds(value);
  if (jsonRows(value, () => true).length <= SHORT) return new Set(all);
  const open = new Set([pathId([])]);
  if (!isFoldable(value)) return open;
  for (const [part, content] of Object.entries(value)) {
    if (!isFoldable(content)) continue;
    open.add(pathId([part]));
    if (Array.isArray(content)) continue;
    for (const [key, item] of Object.entries(content)) {
      if (Array.isArray(item) && item.length > 0 && (item.length <= FEW || keys.includes(key))) {
        open.add(pathId([part, key]));
      }
    }
  }
  return open;
}
