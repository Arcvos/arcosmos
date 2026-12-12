// What a page is, in schema.org's terms, for search engines: the site, its publisher and the
// API on the home page (the publisher again on the about page, the API on its reference), each
// app as a free web application, where every page sits in the site (breadcrumbs), and each lab
// activity as a learning resource. pageHead writes it as one JSON-LD graph; the router escapes
// it.
import { APPS, appPath } from "#/components/apps/app-list";
import { DATA_SOURCES } from "#/components/sources/sources";
import {
  COMPARISON_IMAGE_LICENSE,
  SHARE_IMAGE_SIZE,
  appImage,
  type ShareImage,
} from "./share-images";
import {
  SITE_NAME,
  SITE_OPERATOR,
  SITE_ORIGIN,
  SITE_SUMMARY,
  SOURCE_REPO,
  pageHead,
  siteUrl,
  type PageHeadOptions,
} from "./site";

/** One node of a page's graph. */
export type Thing = Record<string, unknown>;

const ORGANIZATION_ID = `${SITE_ORIGIN}/#organization`;
const WEBSITE_ID = `${SITE_ORIGIN}/#website`;
const API_ID = `${SITE_ORIGIN}/#api`;

/**
 * Arcosmos's own pages elsewhere, which say they are Arcosmos and link back here. Search
 * engines join them into one entity by this list, so add a profile here (LinkedIn, X,
 * Bluesky) once it exists and links to the site.
 */
export const SAME_AS = [
  SOURCE_REPO,
  "https://www.npmjs.com/org/arcosmos",
  "https://pypi.org/project/arcosmos/",
];

/**
 * Who publishes the site: Arcosmos, the name it's known by, run by Arcvos LLC. Described in
 * full on the home page and the about page, where search engines look for it.
 */
function organization(): Thing {
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: SITE_NAME,
    legalName: SITE_OPERATOR,
    url: `${SITE_ORIGIN}/`,
    logo: `${SITE_ORIGIN}/favicon-192.png`,
    description: SITE_SUMMARY,
    founder: { "@type": "Person", name: "Austin Davis" },
    sameAs: SAME_AS,
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      url: siteUrl("/contact"),
    },
  };
}

/** The API itself, what Arcosmos is: on the home page and its reference. */
export function apiNode(): Thing {
  return {
    "@type": "WebAPI",
    "@id": API_ID,
    name: "Arcosmos API",
    description:
      "One API for astronomical data: object resolution by name or designation, stars, exoplanets, nearby-star and cone searches, cross-matching, and catalog records from Gaia DR3 and DR4, SIMBAD, VizieR and the NASA Exoplanet Archive, each value with its unit, uncertainty and source.",
    documentation: siteUrl("/docs/api"),
    provider: { "@id": ORGANIZATION_ID },
  };
}

/** The site and who publishes it, for the home page. */
export function siteGraph(): Thing[] {
  return [
    organization(),
    {
      "@type": "WebSite",
      "@id": WEBSITE_ID,
      name: SITE_NAME,
      url: `${SITE_ORIGIN}/`,
      description: SITE_SUMMARY,
      inLanguage: "en",
      publisher: { "@id": ORGANIZATION_ID },
    },
    apiNode(),
  ];
}

/** The about page: a page about the organization, described there in full. */
export function aboutGraph(): Thing[] {
  const url = siteUrl("/about");
  return [
    { "@type": "AboutPage", url, name: "About Arcosmos", mainEntity: { "@id": ORGANIZATION_ID } },
    organization(),
    breadcrumbs([{ name: "About", url }]),
  ];
}

/** One step of a page's breadcrumb trail. */
export interface Crumb {
  name: string;
  url: string;
}

/** Where a page sits in the site: the trail from the home page to it, the page last. */
export function breadcrumbs(trail: Crumb[]): Thing {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [{ name: "Home", url: `${SITE_ORIGIN}/` }, ...trail].map((crumb, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: crumb.name,
      item: crumb.url,
    })),
  };
}

export const APPS_CRUMB: Crumb = { name: "Apps", url: siteUrl("/apps") };
export const SOURCES_CRUMB: Crumb = { name: "Data sources", url: siteUrl("/sources") };
export const CLASSROOM_CRUMB: Crumb = { name: "Classroom", url: siteUrl("/labs") };

/** The address of an app's own page: the page it opens on (appPath), else its route. */
function appUrl(to: string) {
  const app = APPS.find((a) => a.to === to);
  return siteUrl(app ? appPath(app) : to);
}

/**
 * An app's page. Its own page (no `result`) describes the app as a free web application; a
 * result's page (an object, a pair, a map) only adds the result to the trail, since the page
 * is about the result. An app that opens on a result's page (the size comparison, on the Sun
 * beside Betelgeuse) is described there.
 */
export function appGraph(to: string, result?: Crumb): Thing[] {
  const app = APPS.find((a) => a.to === to);
  if (!app) return [];
  const own: Crumb = { name: app.title, url: appUrl(to) };
  if (result) return [breadcrumbs([APPS_CRUMB, own, result])];
  return [
    {
      "@type": "WebApplication",
      name: app.title,
      url: own.url,
      description: app.summary,
      applicationCategory: "EducationalApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      publisher: { "@id": ORGANIZATION_ID },
    },
    breadcrumbs([APPS_CRUMB, own]),
  ];
}

/** A data source's page, in the trail under the sources. */
export function sourceGraph(to: string): Thing[] {
  const source = DATA_SOURCES.find((s) => s.to === to);
  return source ? [breadcrumbs([SOURCES_CRUMB, { name: source.title, url: siteUrl(to) }])] : [];
}

/**
 * An app page's head: pageHead's, with the app's graph and its share image, and any other
 * nodes the page gives after them. A page whose canonical address isn't the app's own is a
 * result's, named in the trail by its title up to the first colon: "Betelgeuse" for
 * "Betelgeuse: size, distance and temperature | Arcosmos".
 */
export function appHead(to: string, options: PageHeadOptions) {
  const { title, canonical } = options;
  const result =
    canonical === undefined || canonical === appUrl(to)
      ? undefined
      : { name: title.replace(/ \| Arcosmos$/, "").split(": ")[0], url: canonical };
  return pageHead({
    image: appImage(to),
    ...options,
    structuredData: [...appGraph(to, result), ...(options.structuredData ?? [])],
  });
}

/**
 * A picture the site offers for reuse, with its license, so an image search can say so and
 * how to credit it: a size comparison's picture, CC BY 4.0, credited to Arcosmos, on the page
 * that says so.
 */
export function licensedImage(image: ShareImage, page: string): Thing {
  return {
    "@type": "ImageObject",
    contentUrl: `${SITE_ORIGIN}${image.src}`,
    caption: image.alt,
    width: SHARE_IMAGE_SIZE.width,
    height: SHARE_IMAGE_SIZE.height,
    encodingFormat: "image/jpeg",
    license: COMPARISON_IMAGE_LICENSE.url,
    acquireLicensePage: page,
    creditText: SITE_NAME,
    creator: { "@type": "Organization", name: SITE_NAME, url: `${SITE_ORIGIN}/` },
  };
}

/** A lab activity: a free learning resource of so many minutes, for introductory astronomy. */
export function learningResource({
  name,
  description,
  url,
  minutes,
}: {
  name: string;
  description: string;
  url: string;
  minutes: number;
}): Thing {
  return {
    "@type": "LearningResource",
    name,
    description,
    url,
    learningResourceType: "Lab activity",
    educationalLevel: "Introductory college astronomy",
    timeRequired: `PT${minutes}M`,
    isAccessibleForFree: true,
    inLanguage: "en",
    publisher: { "@id": ORGANIZATION_ID },
  };
}
