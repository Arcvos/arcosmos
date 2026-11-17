import { createFileRoute } from "@tanstack/react-router";
import { apiFetch, apiOrigin } from "#/server/api";

/** Where the API mounts v1 (V1_BASE in api/src/v1/index.ts). */
const V1_BASE = "/api/v1";

// The API's OpenAPI document, relayed for the reference page at /docs/api so the browser
// reads it from this site rather than from the API.
export const Route = createFileRoute("/docs/api/openapi.json")({
  server: {
    handlers: {
      GET: async () => {
        let document: { servers?: { url: string }[] };
        try {
          const res = await apiFetch(new URL(`${V1_BASE}/openapi.json`, apiOrigin()));
          if (!res.ok) throw new Error(`the API answered ${res.status}`);
          document = await res.json();
        } catch (err) {
          console.error("Could not load the OpenAPI document:", err);
          return Response.json(
            {
              error: {
                code: "api_unavailable",
                message: "The API reference could not be loaded. Try again shortly.",
              },
            },
            { status: 502 },
          );
        }

        // The document names its server relative to the API (/api/v1), which on this site
        // would mean the frontend. Made absolute, code samples and "Try it" requests reach
        // the API itself.
        document.servers = (document.servers ?? [{ url: V1_BASE }]).map((server) => ({
          ...server,
          url: new URL(server.url, apiOrigin()).href,
        }));
        return Response.json(document);
      },
    },
  },
});
