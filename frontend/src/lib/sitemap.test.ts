import { expect, it } from "vite-plus/test";
import { sitemapUrls } from "./sitemap";

it("lists the accessibility page at its canonical address", () => {
  expect(sitemapUrls()).toContain("https://arcosmos.space/accessibility");
});
