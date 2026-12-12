import { describe, expect, it } from "vite-plus/test";
import { SITE_ORIGIN, SITE_SUMMARY, pageHead, siteUrl } from "./site";
import {
  SAME_AS,
  aboutGraph,
  appHead,
  breadcrumbs,
  learningResource,
  licensedImage,
  siteGraph,
  sourceGraph,
} from "./structured-data";

/** The graph a head writes as JSON-LD, or null when it writes none. */
function graphOf(head: { meta: object[] }) {
  const entry = head.meta.find((m) => "script:ld+json" in m) as
    | { "script:ld+json": { "@context": string; "@graph": Record<string, unknown>[] } }
    | undefined;
  return entry ? entry["script:ld+json"] : null;
}

const typesOf = (graph: Record<string, unknown>[]) => graph.map((thing) => thing["@type"]);

describe("structured data in a page's head", () => {
  it("is one schema.org graph, for an indexed page", () => {
    const head = pageHead({
      title: "Arcosmos",
      description: "The site.",
      canonical: siteUrl("/"),
      structuredData: siteGraph(),
    });
    const ld = graphOf(head);
    expect(ld?.["@context"]).toBe("https://schema.org");
    expect(typesOf(ld!["@graph"])).toEqual(["Organization", "WebSite", "WebAPI"]);
  });

  it("says what Arcosmos is, who runs it, and where else it is", () => {
    const [organization, website, api] = siteGraph();
    expect(organization).toMatchObject({
      name: "Arcosmos",
      legalName: "Arcvos LLC",
      description: SITE_SUMMARY,
      sameAs: SAME_AS,
    });
    expect(SITE_SUMMARY).toMatch(/^Arcosmos is one API for astronomical data/);
    for (const url of SAME_AS) expect(url).toMatch(/^https:\/\//);
    expect(website).toMatchObject({
      description: SITE_SUMMARY,
      publisher: { "@id": organization["@id"] },
    });
    expect(api).toMatchObject({
      documentation: `${SITE_ORIGIN}/docs/api`,
      provider: { "@id": organization["@id"] },
    });
  });

  it("describes the organization on the about page too", () => {
    const graph = aboutGraph();
    expect(typesOf(graph)).toEqual(["AboutPage", "Organization", "BreadcrumbList"]);
    expect(graph[0].mainEntity).toEqual({ "@id": graph[1]["@id"] });
    expect(graph[1]).toEqual(siteGraph()[0]);
  });

  it("is left out of a page kept out of search", () => {
    const head = pageHead({
      title: "Nothing found",
      description: "",
      canonical: siteUrl("/apps/lookup"),
      noindex: true,
      structuredData: siteGraph(),
    });
    expect(graphOf(head)).toBeNull();
  });
});

describe("breadcrumbs", () => {
  it("start at the home page and count from 1", () => {
    const trail = breadcrumbs([{ name: "Apps", url: siteUrl("/apps") }]);
    expect(trail.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "Apps", item: `${SITE_ORIGIN}/apps` },
    ]);
  });

  it("put a source under the sources", () => {
    const [trail] = sourceGraph("/sources/gaia");
    expect((trail.itemListElement as { name: string }[]).map((crumb) => crumb.name)).toEqual([
      "Home",
      "Data sources",
      "Gaia",
    ]);
    expect(sourceGraph("/sources/nowhere")).toEqual([]);
  });
});

describe("an app's page", () => {
  const base = { title: "Star lookup: find any star | Arcosmos", description: "." };

  it("describes the app as a free web application on its own page", () => {
    const graph = graphOf(
      appHead("/apps/lookup", { ...base, canonical: siteUrl("/apps/lookup") }),
    )!;
    expect(typesOf(graph["@graph"])).toEqual(["WebApplication", "BreadcrumbList"]);
    expect(graph["@graph"][0]).toMatchObject({
      url: `${SITE_ORIGIN}/apps/lookup`,
      isAccessibleForFree: true,
      offers: { price: "0" },
    });
  });

  it("describes an app with no page of its own at the page it opens on", () => {
    const home = `${SITE_ORIGIN}/compare/sun-vs-betelgeuse`;
    const own = graphOf(
      appHead("/apps/sizes", {
        title: "Sun vs Betelgeuse: star size comparison | Arcosmos",
        description: ".",
        canonical: home,
      }),
    )!["@graph"];
    expect(typesOf(own)).toEqual(["WebApplication", "BreadcrumbList"]);
    expect(own[0]).toMatchObject({ name: "Star size comparison", url: home });

    // Another pair is a result of the app, whose own crumb is that page too.
    const other = graphOf(
      appHead("/apps/sizes", {
        title: "Rigel vs Betelgeuse: size comparison | Arcosmos",
        description: ".",
        canonical: `${SITE_ORIGIN}/compare/rigel-vs-betelgeuse`,
      }),
    )!["@graph"];
    expect(typesOf(other)).toEqual(["BreadcrumbList"]);
    const crumbs = other[0].itemListElement as { name: string; item: string }[];
    expect(crumbs.map((c) => c.name)).toEqual([
      "Home",
      "Apps",
      "Star size comparison",
      "Rigel vs Betelgeuse",
    ]);
    expect(crumbs[2].item).toBe(home);
  });

  it("names a result in the trail by its title up to the colon", () => {
    const canonical = siteUrl("/apps/lookup", { q: "Betelgeuse" });
    const head = appHead("/apps/lookup", {
      title: "Betelgeuse: size, distance and temperature | Arcosmos",
      description: ".",
      canonical,
    });
    const graph = graphOf(head)!["@graph"];
    expect(typesOf(graph)).toEqual(["BreadcrumbList"]);
    const crumbs = graph[0].itemListElement as { name: string; item: string }[];
    expect(crumbs.map((c) => c.name)).toEqual(["Home", "Apps", "Object lookup", "Betelgeuse"]);
    expect(crumbs.at(-1)?.item).toBe(canonical);
  });

  it("adds a comparison's picture after the trail, with its license and credit", () => {
    const canonical = `${SITE_ORIGIN}/compare/sun-vs-antares`;
    const image = { src: "/share/compare/sun-vs-antares-0123abcd.jpg", alt: "Sun vs Antares." };
    const graph = graphOf(
      appHead("/apps/sizes", {
        title: "Sun vs Antares size comparison: 680 times wider | Arcosmos",
        description: ".",
        canonical,
        image,
        structuredData: [licensedImage(image, canonical)],
      }),
    )!["@graph"];
    expect(typesOf(graph)).toEqual(["BreadcrumbList", "ImageObject"]);
    expect(graph[1]).toMatchObject({
      contentUrl: `${SITE_ORIGIN}${image.src}`,
      license: "https://creativecommons.org/licenses/by/4.0/",
      acquireLicensePage: canonical,
      creditText: "Arcosmos",
    });
  });
});

describe("a lab activity", () => {
  it("is a free learning resource of so many minutes", () => {
    expect(
      learningResource({
        name: "Census",
        description: ".",
        url: siteUrl("/labs/hr/census"),
        minutes: 25,
      }),
    ).toMatchObject({
      "@type": "LearningResource",
      timeRequired: "PT25M",
      isAccessibleForFree: true,
    });
  });
});
