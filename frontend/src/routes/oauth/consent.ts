import { createFileRoute } from "@tanstack/react-router";
import { passOn } from "#/server/oauth-pages";

// Where the API sends someone signed in when an app asks to connect to their account and
// they haven't allowed it yet (consentPage in api/src/oauth.ts). It moves the signed request
// to /connect as one parameter, which the router keeps exactly as sent (lib/oauth-request.ts).
export const Route = createFileRoute("/oauth/consent")({
  server: { handlers: { GET: ({ request }) => passOn(request, "/connect") } },
});
