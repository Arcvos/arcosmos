import { createFileRoute } from "@tanstack/react-router";
import { passOn } from "#/server/oauth-pages";

// Where the API sends someone who isn't signed in when an app asks to connect to their
// account (loginPage in api/src/oauth.ts). It moves the signed request to /sign-in as one
// parameter, which the router keeps exactly as sent (lib/oauth-request.ts).
export const Route = createFileRoute("/oauth/sign-in")({
  server: { handlers: { GET: ({ request }) => passOn(request, "/sign-in") } },
});
