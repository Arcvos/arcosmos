// The pages the sitemap lists: every public page that stands on its own, by the address its
// head names as canonical. Pages for someone signed in, and pages of one query's result that
// nothing else links to, are left out; search engines find those through links, if at all.
import { APPS, appPath } from "#/components/apps/app-list";
import { constellationUrl } from "#/components/apps/constellations/address";
import { FIGURES } from "#/components/apps/constellations/figures";
import { GUIDES } from "#/components/docs/guides/guides";
import { STAR_LISTS } from "#/components/lists/lists";
import { DATA_SOURCES } from "#/components/sources/sources";
import { LABS, stepUrl } from "#/lib/labs";
import { comparisonImageSrc } from "#/lib/share-images";
import { SITE_ORIGIN, siteUrl } from "#/lib/site";

/** Every address the sitemap lists, in the order of the site's own menus. */
export function sitemapUrls(): string[] {
  return [
    siteUrl("/"),
    siteUrl("/apps"),
    ...APPS.map((app) => siteUrl(appPath(app))),
    ...STAR_LISTS.map((list) => siteUrl(list.to)),
    ...FIGURES.map((figure) => constellationUrl(figure.key)),
    siteUrl("/sources"),
    ...DATA_SOURCES.map((source) => siteUrl(String(source.to))),
    ...(LABS.length > 0 ? [siteUrl("/labs"), siteUrl("/labs/pilot")] : []),
    ...LABS.flatMap((lab) => [
      siteUrl(`/labs/${lab.id}`),
      ...lab.activities.map((activity) => stepUrl(SITE_ORIGIN, lab, activity, 0)),
    ]),
    siteUrl("/docs/api"),
    siteUrl("/docs/guides"),
    ...GUIDES.map((guide) => siteUrl(guide.to)),
    siteUrl("/pricing"),
    siteUrl("/about"),
    siteUrl("/contact"),
    siteUrl("/accessibility"),
    siteUrl("/privacy"),
    siteUrl("/terms"),
  ];
}

/** A size comparison's own picture, by its page's address (lib/share-images.ts), or null. */
function imageOf(url: string): string | null {
  const key = url.match(/\/compare\/([^/?#]+)$/)?.[1];
  const src = key ? comparisonImageSrc(key) : null;
  return src ? siteUrl(src) : null;
}

/**
 * The sitemap itself, in the sitemaps.org format, with Google's image extension naming the
 * size comparisons' own pictures, so an image search finds them.
 */
export function sitemapXml(urls: string[]) {
  const entries = urls.map((url) => {
    const image = imageOf(url);
    const loc = `<loc>${escapeXml(url)}</loc>`;
    return image
      ? `  <url>${loc}<image:image><image:loc>${escapeXml(image)}</image:loc></image:image></url>`
      : `  <url>${loc}</url>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...entries,
    "</urlset>",
    "",
  ].join("\n");
}

function escapeXml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
