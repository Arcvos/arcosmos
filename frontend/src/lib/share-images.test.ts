import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { APPS } from "#/components/apps/app-list";
import COMPARISON_IMAGES from "./comparison-images.json";
import {
  SHARE_IMAGE_SIZE,
  SHARE_IMAGES,
  appImage,
  comparisonImage,
  comparisonImageSrc,
} from "./share-images";
import { SITE_ORIGIN, pageHead } from "./site";
import { sitemapXml } from "./sitemap";
import { appHead } from "./structured-data";

/** A JPEG's size, from its start-of-frame marker. */
function jpegSize(bytes: Buffer) {
  expect(bytes.readUInt16BE(0)).toBe(0xffd8);
  let at = 2;
  while (at < bytes.length) {
    const marker = bytes.readUInt16BE(at);
    if (marker >= 0xffc0 && marker <= 0xffc2) {
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    }
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  throw new Error("no start of frame");
}

describe("the share images", () => {
  it("are each a JPEG in public/, of the size the tags give", () => {
    for (const image of Object.values(SHARE_IMAGES)) {
      const bytes = readFileSync(join(process.cwd(), "public", image.src));
      expect(jpegSize(bytes), image.src).toEqual(SHARE_IMAGE_SIZE);
      expect(image.alt.length).toBeGreaterThan(20);
    }
  });

  it("give each app its own, or the site's", () => {
    expect(appImage("/apps/sizes")).toBe(SHARE_IMAGES.sizes);
    expect(appImage("/apps/milky-way")).toBe(SHARE_IMAGES.site);
    for (const app of APPS) expect(appImage(String(app.to)).src).toMatch(/^\/share\//);
  });
});

describe("the comparisons' pictures", () => {
  const entries = Object.entries(COMPARISON_IMAGES);

  it("are each a JPEG in public/share/compare/, named for its comparison", () => {
    for (const [key, entry] of entries) {
      expect(entry.src.startsWith(`/share/compare/${key}-`), entry.src).toBe(true);
      expect(entry.src.slice(`/share/compare/${key}-`.length)).toMatch(/^[0-9a-f]{8}\.jpg$/);
      const bytes = readFileSync(join(process.cwd(), "public", entry.src));
      expect(jpegSize(bytes), entry.src).toEqual(SHARE_IMAGE_SIZE);
      expect(entry.title, key).toMatch(/ vs /);
    }
  });

  it("leave no picture behind that the list doesn't name", () => {
    const listed = new Set(entries.map(([, entry]) => entry.src));
    const files = readdirSync(join(process.cwd(), "public", "share", "compare"), {
      withFileTypes: true,
    }).filter((f) => f.isFile());
    for (const file of files) expect(listed).toContain(`/share/compare/${file.name}`);
  });

  it("show only while they say what the page says", () => {
    const [key, entry] = entries[0] ?? [];
    if (!key || !entry) return;
    expect(comparisonImage(key, entry.sentence)).toEqual({
      src: entry.src,
      alt: `${entry.title}, drawn to scale. ${entry.sentence}`,
    });
    expect(comparisonImage(key, "Another sentence.")).toBeNull();
    expect(comparisonImage("nothing-vs-nobody", entry.sentence)).toBeNull();
  });

  it("are named in the sitemap beside their pages", () => {
    const [key] = entries[0] ?? [];
    if (!key) return;
    const xml = sitemapXml([`${SITE_ORIGIN}/compare/${key}`, `${SITE_ORIGIN}/pricing`]);
    expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    expect(xml).toContain(
      `<image:image><image:loc>${SITE_ORIGIN}${comparisonImageSrc(key)}</image:loc></image:image>`,
    );
    expect(xml).toContain(`<url><loc>${SITE_ORIGIN}/pricing</loc></url>`);
  });
});

describe("a page's preview", () => {
  const base = { title: "Pricing | Arcosmos", description: "." };

  it("is a large card with the site's image unless the page gives its own", () => {
    const head = pageHead(base);
    expect(head.meta).toContainEqual({ name: "twitter:card", content: "summary_large_image" });
    expect(head.meta).toContainEqual({
      property: "og:image",
      content: `${SITE_ORIGIN}${SHARE_IMAGES.site.src}`,
    });
    expect(head.meta).toContainEqual({ property: "og:image:alt", content: SHARE_IMAGES.site.alt });
    expect(head.meta).toContainEqual({ property: "og:image:width", content: "1200" });

    const own = pageHead({ ...base, image: SHARE_IMAGES.nearestStars });
    expect(own.meta).toContainEqual({
      name: "twitter:image",
      content: `${SITE_ORIGIN}${SHARE_IMAGES.nearestStars.src}`,
    });
  });

  it("is the app's image on its pages, results included", () => {
    const head = appHead("/apps/sizes", {
      title: "Sun vs Betelgeuse: size comparison | Arcosmos",
      description: ".",
      canonical: `${SITE_ORIGIN}/compare/sun-vs-betelgeuse`,
    });
    expect(head.meta).toContainEqual({
      property: "og:image",
      content: `${SITE_ORIGIN}${SHARE_IMAGES.sizes.src}`,
    });
  });
});
