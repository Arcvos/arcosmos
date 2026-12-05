import { createFileRoute } from "@tanstack/react-router";
import { notableNames } from "#/lib/notable-objects";
import { pathOf } from "#/lib/object-paths";
import { siteUrl } from "#/lib/site";
import { sitemapUrls, sitemapXml } from "#/lib/sitemap";
import { objectPagesOf } from "#/server/object-pages";

// The sitemap robots.txt names (public/robots.txt): every public page that stands on its own
// (lib/sitemap.ts), then the pages of well-known objects (lib/notable-objects.ts). Those are
// found through the API, so their addresses follow its data; if it can't be reached, the
// sitemap lists the rest and isn't kept as long.
export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        let objects: string[] = [];
        try {
          objects = (await objectPagesOf(notableNames())).map((path) => siteUrl(pathOf(path)));
        } catch (err) {
          console.error("The sitemap's object pages couldn't be listed:", err);
        }
        return new Response(sitemapXml([...sitemapUrls(), ...objects]), {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": `public, max-age=${objects.length > 0 ? 86400 : 300}`,
          },
        });
      },
    },
  },
});
