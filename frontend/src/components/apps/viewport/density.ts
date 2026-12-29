// How crowded a chart is, in words: for someone who can't see it, what its shading shows of
// where the points lie. Never a count, which a lab's step may be asking for.

const WORDS = ["none", "a few", "some", "many", "very many"] as const;

/**
 * Where the points lie along one strip of a chart: runs of bins as crowded as each other, from
 * the first that holds any to the last, the empty ones between them included, since a gap is
 * what tells two groups apart. `edges` has one more than `counts`; `steps` are the counts from
 * which a bin holds some, many and very many. Empty when the strip is.
 */
export function crowding(
  counts: readonly number[],
  edges: readonly (number | string)[],
  steps: readonly [some: number, many: number, veryMany: number],
): string {
  const levels = counts.map((n) => (n === 0 ? 0 : 1 + steps.filter((step) => n >= step).length));
  const first = levels.findIndex((level) => level > 0);
  if (first < 0) return "";
  const last = levels.length - 1 - [...levels].reverse().findIndex((level) => level > 0);
  const runs: string[] = [];
  let from = first;
  for (let i = first; i <= last; i++) {
    if (i < last && levels[i + 1] === levels[i]) continue;
    runs.push(`${WORDS[levels[i]]} from ${edges[from]} to ${edges[i + 1]}`);
    from = i + 1;
  }
  return runs.join(", ");
}

/** What the words above mean, under a table of them. */
export const CROWDING_NOTE =
  "From a few to some, many and very many, each word means several times as many as the one before.";
