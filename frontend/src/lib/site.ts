// What every page's head says about it, for search engines and link previews: its title and
// description, the one address it should be known by (its canonical URL), and the Open Graph
// and Twitter tags a shared link is previewed from.
//
// The canonical address is always on production, whatever host served the page, so a copy
// reached another way (a preview address, a query spelled differently) points search engines
// at the one to index. A labs' page's is on the labs' host (lib/hosts.ts). Only a page's leaf route sets one: the router doesn't merge
// links across routes as it does meta tags, so two routes setting one would print both.

import { LABS_ORIGIN, isLabsRoute, labsAddressOf } from "./hosts";
import { SHARE_IMAGE_SIZE, SHARE_IMAGES, type ShareImage } from "./share-images";

/** The production site. Canonical addresses are on it, but the labs' (lib/hosts.ts). */
export const SITE_ORIGIN = "https://arcosmos.space";

export const SITE_NAME = "Arcosmos";

/**
 * What Arcosmos is, in the words the site always uses for it: the home page's heading and
 * description, the about page, the footer, the structured data and /llms.txt. Search engines
 * and AI answers learn a name from the sentences it keeps appearing in, so say it the same way
 * everywhere ("one API for astronomical data"), never a synonym.
 */
export const SITE_SUMMARY =
  "Arcosmos is one API for astronomical data: ESA's Gaia, SIMBAD, VizieR and the NASA Exoplanet Archive in one schema, with every value traced to its source.";

/** The home page's title and description, which a page with no head of its own shows too. */
export const HOME_TITLE = "Arcosmos: one API for astronomical data, Gaia to exoplanets";
export const HOME_DESCRIPTION =
  "Arcosmos is one API for astronomical data. Look up stars and exoplanets by name from Gaia, SIMBAD, VizieR and the NASA Exoplanet Archive, every value traced to its source.";

/** Who runs Arcosmos, as the privacy policy names it. */
export const SITE_OPERATOR = "Arcvos LLC";

/** Where the site's code lives: the header and the about page link it. */
export const SOURCE_REPO = "https://github.com/Arcvos/arcosmos";

type QueryValue = string | number | boolean | null | undefined;

/**
 * A page's address in production, from its route's path: on the site, or for a labs' route
 * on the labs' host at its short address (`/labs/hr` is https://labs.arcosmos.space/hr).
 * Then its query in the order given. Empty values, `false` and nulls are left out, so a
 * default can be passed as `undefined`. Spaces are written as `+`, as the router's own links
 * write them.
 */
export function siteUrl(path: string, query: Record<string, QueryValue> = {}): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    params.set(name, String(value));
  }
  const search = params.toString();
  const address = isLabsRoute(path)
    ? `${LABS_ORIGIN}${labsAddressOf(path)}`
    : `${SITE_ORIGIN}${path}`;
  return `${address}${search ? `?${search}` : ""}`;
}

export interface PageHeadOptions {
  title: string;
  description: string;
  /** The address to index the page by, from siteUrl. Left out of a page kept out of search. */
  canonical?: string;
  /**
   * Keeps the page out of search results: a query that found nothing, an object too thin to
   * stand on its own, a page only for someone signed in. Such a page names no canonical.
   */
  noindex?: boolean;
  /** What the page is in schema.org's terms (lib/structured-data.ts), for an indexed page. */
  structuredData?: Record<string, unknown>[];
  /** The picture a shared link previews with (lib/share-images.ts); the site's by default. */
  image?: ShareImage;
}

/**
 * A route's `head`: the page's title, description, canonical address, preview tags and
 * structured data. The router dedupes meta tags by name, but not JSON-LD, so only a page's
 * leaf route gives structured data.
 */
export function pageHead({
  title,
  description,
  canonical,
  noindex = false,
  structuredData = [],
  image = SHARE_IMAGES.site,
}: PageHeadOptions) {
  const indexed = !noindex && canonical !== undefined;
  const imageUrl = `${SITE_ORIGIN}${image.src}`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:image", content: imageUrl },
      { property: "og:image:width", content: String(SHARE_IMAGE_SIZE.width) },
      { property: "og:image:height", content: String(SHARE_IMAGE_SIZE.height) },
      { property: "og:image:type", content: "image/jpeg" },
      { property: "og:image:alt", content: image.alt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: imageUrl },
      { name: "twitter:image:alt", content: image.alt },
      ...(indexed ? [{ property: "og:url", content: canonical }] : []),
      ...(noindex ? [{ name: "robots", content: "noindex" }] : []),
      ...(indexed && structuredData.length > 0
        ? [{ "script:ld+json": { "@context": "https://schema.org", "@graph": structuredData } }]
        : []),
    ],
    links: indexed ? [{ rel: "canonical", href: canonical }] : [],
  };
}

/**
 * Whether an object id is one the API computes for a Gaia source it holds no row for
 * (`67616961-…`, 'gaia', then the release). There are about two billion of them, each a page
 * with a handful of Gaia's numbers, so their pages are kept out of search.
 */
export function isComputedGaiaId(id: string) {
  return id.startsWith("67616961-");
}
