import { createFileRoute } from "@tanstack/react-router";
import { api } from "#/server/api";

// Every star in the nearby-stars table, as GET /api/v1/stars/all gives it (an Arrow IPC
// stream, about 15.5 MB), relayed for the neighborhood app's "All" option. The browser never
// calls the API itself, so this site fetches it with its own key for the visitor, as its
// server functions do, and streams it on unparsed.
//
// Gzipped on the way, to about 9 MB: Cloudflare compresses text and JSON on its own, but not
// Arrow's media type. Declaring Content-Encoding has the Workers runtime compress the body.
// (`wrangler dev` and the Vite plugin send it uncompressed, under mf-content-encoding.)
// Errors are relayed as the API gave them.
export const Route = createFileRoute("/apps/neighborhood/stars.arrow")({
  server: {
    handlers: {
      GET: async () => {
        let res: Response;
        try {
          res = await api("neighborhood").stars.all.$get();
        } catch (err) {
          console.error("Could not load every star:", err);
          return Response.json(
            {
              error: {
                code: "api_unavailable",
                message: "The app couldn't reach the Arcosmos API.",
              },
            },
            { status: 502 },
          );
        }
        if (!res.ok) {
          return new Response(res.body, {
            status: res.status,
            headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
          });
        }
        return new Response(res.body, {
          headers: {
            "Content-Type":
              res.headers.get("Content-Type") ?? "application/vnd.apache.arrow.stream",
            "Content-Encoding": "gzip",
            // A browser may keep it for an hour: it changes only with a new catalog release.
            "Cache-Control": "private, max-age=3600",
          },
        });
      },
    },
  },
});
