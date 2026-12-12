import { describe, expect, it } from "vite-plus/test";
import type { ComparisonGroup } from "#/server/comparisons";
import type { ComparisonPage } from "#/server/object-pages";
import { pairOfPath, relatedComparisons } from "./related";

const page = (a: string, b: string): ComparisonPage => ({
  path: `/compare/${a}-vs-${b}`,
  objects: [
    { id: a, name: a },
    { id: b, name: b },
  ],
});

const GROUPS: ComparisonGroup[] = [
  {
    title: "Stars beside the Sun",
    pages: [page("sun", "betelgeuse"), page("sun", "antares"), page("sun", "sirius")],
  },
  { title: "Small stars beside the Sun", pages: [page("proxima", "sun")] },
  {
    title: "Stars beside each other",
    pages: [page("antares", "betelgeuse"), page("sirius", "vega")],
  },
];

describe("relatedComparisons", () => {
  it("gives the larger body's comparisons first, then the smaller's, less its own pair", () => {
    const paths = relatedComparisons(GROUPS, "antares", "sun").map((p) => p.path);
    expect(paths).toEqual([
      "/compare/antares-vs-betelgeuse",
      "/compare/sun-vs-betelgeuse",
      "/compare/sun-vs-sirius",
      "/compare/proxima-vs-sun",
    ]);
  });

  it("leaves out its own pair in either order", () => {
    const paths = relatedComparisons(GROUPS, "sun", "antares").map((p) => p.path);
    expect(paths).not.toContain("/compare/sun-vs-antares");
  });

  it("gives each comparison once, and at most so many", () => {
    const paths = relatedComparisons(GROUPS, "betelgeuse", "antares").map((p) => p.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toEqual(["/compare/sun-vs-betelgeuse", "/compare/sun-vs-antares"]);
    expect(relatedComparisons(GROUPS, "sun", "sirius", 2)).toHaveLength(2);
  });

  it("gives nothing when no comparison is known", () => {
    expect(relatedComparisons([], "sun", "antares")).toEqual([]);
  });
});

describe("pairOfPath", () => {
  it("reads a comparison's key from its path", () => {
    expect(pairOfPath("/compare/sun-vs-antares")).toBe("sun-vs-antares");
  });
});
