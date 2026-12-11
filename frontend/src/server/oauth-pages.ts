// The two addresses the API sends an app's signed request to (routes/oauth/), which pass it
// on to the site's pages as one parameter (lib/oauth-request.ts).
import { withRequest } from "#/lib/oauth-request";

export function passOn(request: Request, page: "/sign-in" | "/connect"): Response {
  const { search } = new URL(request.url);
  const location = search.length > 1 ? withRequest(page, search.slice(1)) : page;
  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
