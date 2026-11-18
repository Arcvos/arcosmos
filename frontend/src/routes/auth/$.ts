import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

// Sign-in. Better Auth runs in the API Worker (api/src/auth.ts), and this site relays its
// /auth/* requests there unchanged, over the API service binding: the URL stays this
// site's, so the session cookie Better Auth sets is this site's own, and the provider's
// callback (/auth/callback/<provider>) comes back here. The API answers these paths only
// for this site's origin (its AUTH_URL).
//
// There is no fallback to API_URL: fetching this site's own URL would only call itself.
async function relay({ request }: { request: Request }) {
  if (!env.API) {
    return Response.json(
      { code: "UNAVAILABLE", message: "Sign-in is unavailable: the API binding is missing." },
      { status: 503 },
    );
  }
  return env.API.fetch(request);
}

export const Route = createFileRoute("/auth/$")({
  server: { handlers: { GET: relay, POST: relay } },
});
