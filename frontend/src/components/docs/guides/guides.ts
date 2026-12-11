// The API's guides: how to do one thing with the API, from curl, TypeScript and Python, each
// a page under /docs/guides. Their index, their side navigation, the footer and the sitemap
// list them from here, in this order: a reader new to the API reads from the top.
import type { LinkProps } from "@tanstack/react-router";
import { pageHead, siteUrl } from "#/lib/site";
import { breadcrumbs, type Crumb } from "#/lib/structured-data";

export interface Guide {
  /** Its page. */
  to: LinkProps["to"] & string;
  /** Its name in menus and its H1. */
  title: string;
  /** One line under its name in the index. */
  summary: string;
  /** Its page's title, for the searches it answers, before " | Arcosmos". */
  headTitle: string;
  /** Its page's description. */
  description: string;
}

export const GUIDES = [
  {
    to: "/docs/guides/getting-started",
    title: "Getting started",
    summary: "A key, a client, and your first request: any star by name, with its sources.",
    headTitle: "Getting started with the Arcosmos astronomy API",
    description:
      "Get an API key and make your first request: look up any star, exoplanet or galaxy by name from curl, TypeScript or Python, and read its values, units, uncertainties and sources.",
  },
  {
    to: "/docs/guides/typescript",
    title: "TypeScript SDK",
    summary: "Install @arcosmos/sdk, fetch data, page through lists, and every method it has.",
    headTitle: "TypeScript SDK for the Arcosmos astronomy API",
    description:
      "Install @arcosmos/sdk and fetch stars, exoplanets and galaxies from TypeScript or JavaScript: typed answers, pages, quantities with units, errors and retries, and a reference of every method.",
  },
  {
    to: "/docs/guides/python",
    title: "Python SDK",
    summary: "Install arcosmos for Python, sync or async, with Astropy, and every method it has.",
    headTitle: "Python SDK for the Arcosmos astronomy API",
    description:
      "Install the arcosmos Python package and fetch stars, exoplanets and galaxies, sync or async: typed answers, pages, Astropy quantities and coordinates, errors, and a reference of every method.",
  },
  {
    to: "/docs/guides/mcp",
    title: "MCP server",
    summary: "Connect Claude, VS Code or any MCP client to the data, and the tools it gets.",
    headTitle: "Astronomy MCP server for Claude, VS Code and AI agents",
    description:
      "Connect Claude Code, Claude, VS Code or any MCP client to Arcosmos, by signing in or with an API key: ten tools that look up stars, planets and galaxies, search exoplanets and nearby stars, and cite their catalogs.",
  },
  {
    to: "/docs/guides/resolve-names",
    title: "Resolving names",
    summary: "Any name or designation to one object: aliases, typos, ambiguity, batches.",
    headTitle: "Resolve star and galaxy names: a name resolver API",
    description:
      "Turn any name or catalog designation into one object: Betelgeuse, alf Ori, HIP 27989, HD 39801 or a Gaia id, through SIMBAD's identifiers, with typo suggestions, batch resolution and name completion.",
  },
  {
    to: "/docs/guides/exoplanets",
    title: "Exoplanets",
    summary: "Search the NASA Exoplanet Archive's planets, a star's planets, every solution.",
    headTitle: "Exoplanet API: search planets by distance, size and orbit",
    description:
      "Search the NASA Exoplanet Archive's confirmed planets by distance, radius, mass, period, temperature and insolation, list a star's planets, and compare every published solution for one.",
  },
  {
    to: "/docs/guides/nearby-stars",
    title: "Nearby stars",
    summary: "The stars within any distance of a star or a point, and distances between them.",
    headTitle: "Nearby stars API: 3D searches and distances between stars",
    description:
      "Find every star within a distance of any star or point in space, measure the distance between two stars, and search the nearest stars by magnitude, color and absolute magnitude.",
  },
  {
    to: "/docs/guides/cone-search",
    title: "Cone search and cross-match",
    summary: "Every object within an angle of a position, and lists of positions matched at once.",
    headTitle: "Cone search and cross-match API for any sky position",
    description:
      "Search every object within an angle of a position or another object, page through dense fields, and cross-match up to 100 positions at once, with stars moved by their proper motion.",
  },
  {
    to: "/docs/guides/gaia",
    title: "Gaia",
    summary: "Any Gaia DR3 or DR4 source by its id, its full record, and cone searches of Gaia.",
    headTitle: "Gaia API: any Gaia DR3 or DR4 source, by id or position",
    description:
      "Look up any of Gaia's two billion sources by its DR3 or DR4 id, read its full record, follow DR3 sources to DR4, and search Gaia DR3 by position, magnitude and parallax.",
  },
  {
    to: "/docs/guides/measurements",
    title: "Measurements and units",
    summary: "How values, units, uncertainties, derived values and sources are given.",
    headTitle: "Measurements, units and uncertainties in the Arcosmos API",
    description:
      "How the Arcosmos API gives a value: its unit, its uncertainty as published (symmetric, asymmetric, percentiles or an error ellipse), limits, derived values with their inputs, and the catalog behind each.",
  },
] as const satisfies Guide[];

export type GuidePath = (typeof GUIDES)[number]["to"];

export const GUIDES_CRUMB: Crumb = { name: "Guides", url: siteUrl("/docs/guides") };

export function guideAt(to: GuidePath): Guide {
  return GUIDES.find((guide) => guide.to === to)!;
}

/** A guide's head: its title and description, canonical address and place in the docs. */
export function guideHead(to: GuidePath) {
  const guide = guideAt(to);
  return pageHead({
    title: `${guide.headTitle} | Arcosmos`,
    description: guide.description,
    canonical: siteUrl(to),
    structuredData: [breadcrumbs([GUIDES_CRUMB, { name: guide.title, url: siteUrl(to) }])],
  });
}
