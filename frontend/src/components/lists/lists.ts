// The site's star lists: pages that answer a search with a table ("nearest stars",
// "brightest stars", "largest stars"), and the indexes of the constellations and the size
// comparisons. The footer and the sitemap list them from here.
import type { LinkProps } from "@tanstack/react-router";
import { siteUrl } from "#/lib/site";
import { breadcrumbs, type Thing } from "#/lib/structured-data";

export interface StarList {
  title: string;
  to: LinkProps["to"] & string;
}

export const STAR_LISTS: StarList[] = [
  { title: "The nearest stars", to: "/nearest-stars" },
  { title: "The brightest stars", to: "/brightest-stars" },
  { title: "The largest stars", to: "/largest-stars" },
  { title: "Constellations", to: "/constellations" },
  { title: "Star size comparisons", to: "/compare" },
];

/** How many stars the nearest and brightest lists show. */
export const LIST_LENGTH = 100;

/**
 * The requests the nearest and brightest lists are read with, as their pages show them. The
 * nearby-stars table's first row is the Sun's own, which the list leaves out.
 */
export const NEAREST_REQUEST = `/stars?sort=distance&limit=${LIST_LENGTH + 1}`;
export const BRIGHTEST_REQUEST = `/stars/bright?limit=${LIST_LENGTH}`;

/** A list's page in the site's trail: from the home page, on its own. */
export function listGraph(to: StarList["to"]): Thing[] {
  const list = STAR_LISTS.find((l) => l.to === to);
  return list ? [breadcrumbs([{ name: list.title, url: siteUrl(to) }])] : [];
}
