// The notable size comparisons (lib/notable-objects.ts), each with its page's address and the
// two objects it draws, for the comparisons' page (/compare) and the links every comparison's
// page gives to others. Linked by their own addresses, not the app's query form, so a search
// engine reaches each page directly rather than through a redirect.
//
// Resolving the names takes a few batch requests, which aren't cached (they're POSTs), so the
// answer is kept in the isolate for an hour: names change only with an identity sync, and a
// stale address still reaches its page through a 301.

import { createServerFn } from "@tanstack/react-start";
import { NOTABLE_PAIR_GROUPS } from "#/lib/notable-objects";
import { comparisonsOf, type ComparisonPage } from "./object-pages";

/** A group of comparisons, as the comparisons' page lists them. */
export interface ComparisonGroup {
  title: string;
  pages: ComparisonPage[];
}

const KEEP_MS = 60 * 60 * 1000;

// Only an answer, never a request in flight: a Worker's request can't wait on another's I/O.
let kept: { at: number; groups: ComparisonGroup[] } | null = null;

/** Each group's comparisons whose names resolve, each page once, in the groups' order. */
async function groupsOf(): Promise<ComparisonGroup[]> {
  const pages = await comparisonsOf(
    NOTABLE_PAIR_GROUPS.flatMap((g) => g.pairs),
    "sizes",
  );
  const seen = new Set<string>();
  let at = 0;
  return NOTABLE_PAIR_GROUPS.map((group) => {
    const found = pages.slice(at, at + group.pairs.length);
    at += group.pairs.length;
    const unique = found.filter((page): page is ComparisonPage => {
      if (!page || seen.has(page.path)) return false;
      seen.add(page.path);
      return true;
    });
    return { title: group.title, pages: unique };
  });
}

/**
 * The notable comparisons by group. An empty list when the API can't be reached: these are
 * links, and a page shows without them.
 */
export const notableComparisons = createServerFn({ method: "GET" }).handler(
  async (): Promise<ComparisonGroup[]> => {
    if (kept && Date.now() - kept.at < KEEP_MS) return kept.groups;
    try {
      const groups = await groupsOf();
      kept = { at: Date.now(), groups };
      return groups;
    } catch (err) {
      console.error("The notable comparisons couldn't be listed:", err);
      return [];
    }
  },
);
