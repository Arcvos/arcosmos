import { createFileRoute } from "@tanstack/react-router";
import { sitemapUrls, sitemapXml } from "#/lib/sitemap";

// The sitemap robots.txt names (public/robots.txt): every public page that stands on its own
// (lib/sitemap.ts). It changes only with a deploy.
export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: () =>
        new Response(sitemapXml(sitemapUrls()), {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        }),
    },
  },
});
