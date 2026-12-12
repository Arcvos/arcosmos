import { createFileRoute } from "@tanstack/react-router";
import { llmsTxt } from "#/lib/llms-txt";

// /llms.txt: what Arcosmos is and where its docs are, for AI assistants and agents
// (lib/llms-txt.ts). Plain text, so a browser shows it rather than downloading it.
export const Route = createFileRoute("/llms.txt")({
  server: {
    handlers: {
      GET: () =>
        new Response(llmsTxt(), {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=86400",
          },
        }),
    },
  },
});
