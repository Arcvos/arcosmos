// Relays a request to the API Worker's Better Auth unchanged, over the API service binding
// (routes/auth/$.ts, and the authorization server's metadata). The URL stays this site's,
// so the session cookie Better Auth sets is this host's own: the site's, or the labs' on
// theirs (lib/hosts.ts). The API answers these paths only for those two origins (its
// AUTH_URL, and labs. before its host).
//
// There is no fallback to API_URL: fetching this site's own URL would only call itself.
import { env } from "cloudflare:workers";

export async function relayToAuth({ request }: { request: Request }): Promise<Response> {
  if (!env.API) {
    return Response.json(
      { code: "UNAVAILABLE", message: "Sign-in is unavailable: the API binding is missing." },
      { status: 503 },
    );
  }
  return env.API.fetch(request);
}
