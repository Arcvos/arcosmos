import { describe, expect, it } from "vite-plus/test";
import { LABS_ORIGIN } from "./hosts";
import { APPS, appPath } from "#/components/apps/app-list";
import { constellationUrl } from "#/components/apps/constellations/address";
import { FIGURES } from "#/components/apps/constellations/figures";
import { GUIDES } from "#/components/docs/guides/guides";
import { STAR_LISTS } from "#/components/lists/lists";
import { SITE_ORIGIN, isComputedGaiaId, pageHead, siteUrl } from "./site";
import { sitemapUrls, sitemapXml } from "./sitemap";

describe("siteUrl", () => {
  it("is on the production site whatever is passed", () => {
    expect(siteUrl("/")).toBe("https://arcosmos.space/");
    expect(siteUrl("/apps/hr")).toBe(`${SITE_ORIGIN}/apps/hr`);
  });

  it("is on the labs' host for a labs' route, at its short address", () => {
    expect(siteUrl("/labs")).toBe(`${LABS_ORIGIN}/`);
    expect(siteUrl("/labs/hr/census", { step: 2 })).toBe(`${LABS_ORIGIN}/hr/census?step=2`);
    expect(siteUrl("/labsx")).toBe(`${SITE_ORIGIN}/labsx`);
  });

  it("writes the query in the order given, spaces as the router's links write them", () => {
    expect(siteUrl("/apps/hr", { q: "Proxima Centauri", d: "50 ly" })).toBe(
      `${SITE_ORIGIN}/apps/hr?q=Proxima+Centauri&d=50+ly`,
    );
  });

  it("leaves out empty values, so a default can be passed as nothing", () => {
    expect(siteUrl("/apps/hr", { q: null, d: undefined, eye: false, x: "" })).toBe(
      `${SITE_ORIGIN}/apps/hr`,
    );
    expect(siteUrl("/apps/hr", { eye: true })).toBe(`${SITE_ORIGIN}/apps/hr?eye=true`);
  });

  it("escapes what a name may hold", () => {
    expect(siteUrl("/apps/lookup", { q: "BD+12 345" })).toBe(
      `${SITE_ORIGIN}/apps/lookup?q=BD%2B12+345`,
    );
  });
});

describe("pageHead", () => {
  const base = { title: "Size comparison | Arcosmos", description: "Two stars to scale." };

  it("names the canonical address in a link and in og:url", () => {
    const head = pageHead({ ...base, canonical: siteUrl("/apps/sizes") });
    expect(head.links).toEqual([{ rel: "canonical", href: `${SITE_ORIGIN}/apps/sizes` }]);
    expect(head.meta).toContainEqual({ property: "og:url", content: `${SITE_ORIGIN}/apps/sizes` });
    expect(head.meta).toContainEqual({ title: base.title });
    expect(head.meta).toContainEqual({ name: "description", content: base.description });
    expect(head.meta).toContainEqual({ property: "og:title", content: base.title });
    expect(head.meta).not.toContainEqual({ name: "robots", content: "noindex" });
  });

  it("names no canonical for a page kept out of search", () => {
    const head = pageHead({ ...base, canonical: siteUrl("/apps/sizes"), noindex: true });
    expect(head.links).toEqual([]);
    expect(head.meta).toContainEqual({ name: "robots", content: "noindex" });
    expect(head.meta.some((m) => "property" in m && m.property === "og:url")).toBe(false);
  });
});

describe("isComputedGaiaId", () => {
  it("tells the ids the API computes for Gaia sources from stored objects' ids", () => {
    expect(isComputedGaiaId("67616961-0003-8000-8000-151d4c9c1e40")).toBe(true);
    expect(isComputedGaiaId("67616961-0004-8000-8000-151d4c9c1e40")).toBe(true);
    expect(isComputedGaiaId("ef957432-56ce-418c-b315-f03357c83dac")).toBe(false);
  });
});

describe("the sitemap", () => {
  const urls = sitemapUrls();

  it("lists each page once, on the production site or the labs' host", () => {
    expect(new Set(urls).size).toBe(urls.length);
    for (const url of urls) {
      expect(url.startsWith(`${SITE_ORIGIN}/`) || url.startsWith(`${LABS_ORIGIN}/`), url).toBe(
        true,
      );
    }
  });

  it("lists the home page, the hubs, every app and every star list", () => {
    expect(urls).toContain(`${SITE_ORIGIN}/`);
    expect(urls).toContain(`${SITE_ORIGIN}/apps`);
    expect(urls).toContain(`${SITE_ORIGIN}/sources`);
    expect(urls).toContain(`${SITE_ORIGIN}/about`);
    for (const app of APPS) expect(urls).toContain(`${SITE_ORIGIN}${appPath(app)}`);
    // An app with no page of its own is listed at the page it opens on, not its route.
    expect(urls).toContain(`${SITE_ORIGIN}/compare/sun-vs-betelgeuse`);
    expect(urls).not.toContain(`${SITE_ORIGIN}/apps/sizes`);
    for (const list of STAR_LISTS) expect(urls).toContain(`${SITE_ORIGIN}${list.to}`);
  });

  it("lists every constellation's own page", () => {
    expect(constellationUrl("orion")).toBe(`${SITE_ORIGIN}/constellations/orion`);
    for (const figure of FIGURES) expect(urls).toContain(constellationUrl(figure.key));
  });

  it("lists the API reference and every guide", () => {
    expect(urls).toContain(`${SITE_ORIGIN}/docs/api`);
    expect(urls).toContain(`${SITE_ORIGIN}/docs/guides`);
    for (const guide of GUIDES) expect(urls).toContain(`${SITE_ORIGIN}${guide.to}`);
  });

  it("leaves out the pages for someone signed in", () => {
    for (const path of ["/account", "/api-keys", "/sign-in"]) {
      expect(urls).not.toContain(`${SITE_ORIGIN}${path}`);
    }
  });

  it("escapes addresses for XML", () => {
    const xml = sitemapXml([`${SITE_ORIGIN}/labs/hr/distance?d=10&bright=false`]);
    expect(xml).toContain(
      `<url><loc>${SITE_ORIGIN}/labs/hr/distance?d=10&amp;bright=false</loc></url>`,
    );
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });
});
