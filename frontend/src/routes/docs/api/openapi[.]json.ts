import { createFileRoute } from "@tanstack/react-router";
import { fetchOpenApiDocument, type OpenApiDocument } from "#/server/openapi";

// The API's OpenAPI document, relayed for the interactive reference (/docs/api/interactive)
// so the browser reads it from this site, not from the API. Its servers are made
// absolute, so code samples and "Try it" requests reach the API itself.
export const Route = createFileRoute("/docs/api/openapi.json")({
  server: {
    handlers: {
      GET: async () => {
        let document: OpenApiDocument;
        try {
          document = await fetchOpenApiDocument();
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
        return Response.json(document);
      },
    },
  },
});
