import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { APPS } from "#/components/apps/app-list";
import { SHARE_IMAGE_SIZE, SHARE_IMAGES, appImage } from "./share-images";
import { SITE_ORIGIN, pageHead } from "./site";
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
    expect(appImage("/apps/gaia")).toBe(SHARE_IMAGES.site);
    for (const app of APPS) expect(appImage(String(app.to)).src).toMatch(/^\/share\//);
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
