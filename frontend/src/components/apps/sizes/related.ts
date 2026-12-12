// The other comparisons a comparison's page links to: the notable ones (lib/notable-objects.ts)
// that draw either of its bodies, the larger's first, since "Sun vs Antares" leads on to
// "Antares vs Betelgeuse" more than to another star beside the Sun.

import type { ComparisonGroup } from "#/server/comparisons";
import type { ComparisonPage } from "#/server/object-pages";

/** How many other comparisons a page links to. */
export const RELATED_MAX = 12;

/**
 * The comparisons that draw either body, the larger's first, then the smaller's, each in its
 * group's order, leaving out the page's own pair in either order.
 */
export function relatedComparisons(
  groups: ComparisonGroup[],
  larger: string,
  smaller: string,
  max = RELATED_MAX,
): ComparisonPage[] {
  const pages = groups.flatMap((g) => g.pages);
  const draws = (page: ComparisonPage, id: string) => page.objects.some((o) => o.id === id);
  const own = (page: ComparisonPage) => draws(page, larger) && draws(page, smaller);
  const picked = new Map<string, ComparisonPage>();
  for (const id of [larger, smaller]) {
    for (const page of pages) {
      if (draws(page, id) && !own(page)) picked.set(page.path, page);
    }
  }
  return [...picked.values()].slice(0, max);
}

/** A comparison's key, from its path: "sun-vs-antares" from "/compare/sun-vs-antares". */
export function pairOfPath(path: string): string {
  return path.replace(/^\/compare\//, "");
}
