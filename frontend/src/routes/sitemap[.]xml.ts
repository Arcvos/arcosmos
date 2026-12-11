import { createFileRoute } from "@tanstack/react-router";
import { NOTABLE_PAIRS, NOTABLE_SYSTEMS, notableNames } from "#/lib/notable-objects";
import { pathOf } from "#/lib/object-paths";
import { siteUrl } from "#/lib/site";
import { sitemapUrls, sitemapXml } from "#/lib/sitemap";
import { comparisonPagesOf, objectPagesOf, systemPagesOf } from "#/server/object-pages";

/** The pages of well-known objects, systems and comparisons (lib/notable-objects.ts). */
async function notablePages(): Promise<string[]> {
  const [objects, systems, comparisons] = await Promise.all([
    objectPagesOf(notableNames()),
    systemPagesOf(NOTABLE_SYSTEMS),
    comparisonPagesOf(NOTABLE_PAIRS),
  ]);
  return [...objects.map(pathOf), ...systems, ...comparisons].map((path) => siteUrl(path));
}

// The sitemap robots.txt names (public/robots.txt): every public page that stands on its own
// (lib/sitemap.ts), then the pages of well-known objects, systems and comparisons. Those are
// found through the API, so their addresses follow its data; if it can't be reached, the
// sitemap lists the rest and isn't kept as long.
export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        let notable: string[] = [];
        try {
          notable = await notablePages();
        } catch (err) {
          console.error("The sitemap's object pages couldn't be listed:", err);
        }
        // Once each: an app that opens on a notable page (the size comparison, on the Sun
        // beside Betelgeuse) lists it among the apps already.
        const urls = [...new Set([...sitemapUrls(), ...notable])];
        return new Response(sitemapXml(urls), {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": `public, max-age=${notable.length > 0 ? 86400 : 300}`,
          },
        });
      },
    },
  },
});
