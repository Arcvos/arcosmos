// The security headers of everything the site's Worker answers, on both hosts: pages,
// redirects, errors, the page cache's hits and what is relayed from the API. src/server.ts
// wraps every request in withSecurityHeaders. Files in public/ and the build's assets are
// served without the Worker: public/_headers gives theirs.
//
// - **Scripts.** Only this site's own files, and the inline scripts carrying the response's
//   nonce (TanStack's hydration data). The nonce is new for each response. The page cache
//   keeps the one a page was rendered with (NONCE_HEADER) and puts the new one in its place,
//   so none is ever sent twice.
// - **Styles** allow inline ones: React writes style attributes into the server's HTML, and
//   Radix and Scalar add <style> elements of their own. A nonce can't cover an attribute.
// - **Framing** is refused everywhere: on /connect one click gives an app access.
// - **The API's origin** is in connect-src on every page, not only on the interactive
//   reference, which calls it: a page reached by a link keeps the policy of the page the
//   visit began on. The Milky Way map's files are the same.
// - **No Cross-Origin-Opener-Policy:** an app may open /connect in a window of its own and
//   wait for it to come back.
// - **HSTS** names this host alone. It has no includeSubDomains (each host sends its own, and
//   a new one shouldn't be bound by this) and no preload, which is hard to undo.
import { AsyncLocalStorage } from "node:async_hooks";
import { NONCES } from "#/lib/csp-nonce";
import type { NonceStore } from "#/lib/csp-nonce";

/** The nonce a page was rendered with, on its way to the page cache. Never sent. */
export const NONCE_HEADER = "X-Page-Nonce";

/** Where the Milky Way map's stars are served from in production (gaia/field/loader.ts). */
const OCTREE_ORIGIN = "https://octree.arcosmos.space";

/** Where Google and GitHub keep people's pictures, which the account menu shows. */
const AVATARS = "https://*.googleusercontent.com https://avatars.githubusercontent.com";

/** One year, in seconds. */
const HSTS = "max-age=31536000";

/**
 * On the global object, not in this module, as the page cache's renders are: the build puts
 * one copy of a module in the Worker's entry and another in the chunk the router is in.
 */
const nonces: NonceStore = ((globalThis as { [NONCES]?: NonceStore })[NONCES] ??=
  new AsyncLocalStorage<string>());

/** 128 random bits, the least a nonce should have. In hex, which nothing ever escapes. */
export function newNonce(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** The policy of a page the site renders. `api` is where the browser reaches the API. */
export function pagePolicy(nonce: string, api: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: blob: ${AVATARS}`,
    `connect-src 'self' ${new URL(api).origin} ${OCTREE_ORIGIN}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** For what isn't a page: it loads nothing and nothing frames it. */
export const DATA_POLICY =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** For a page Better Auth writes itself under /auth (a failed sign-in's), which has only styles. */
export const AUTH_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function policyFor(url: URL, response: Response, nonce: string, api: string): string {
  if (!/^text\/html/i.test(response.headers.get("content-type") ?? "")) return DATA_POLICY;
  return url.pathname.startsWith("/auth/") ? AUTH_POLICY : pagePolicy(nonce, api);
}

/**
 * Answers a request with `respond`, then sets the security headers. While `respond` runs,
 * renderNonce() gives the nonce the response's policy will name.
 */
export async function withSecurityHeaders(
  request: Request,
  respond: () => Promise<Response>,
  api: string,
): Promise<Response> {
  const nonce = newNonce();
  const response = await nonces.run(nonce, respond);
  const url = new URL(request.url);
  // A copy: a redirect's headers, and an answer from the API's binding, can't be changed.
  const answer = new Response(response.body, response);
  const { headers } = answer;
  headers.delete(NONCE_HEADER);
  headers.set("Content-Security-Policy", policyFor(url, response, nonce, api));
  // For browsers from before frame-ancestors.
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  // A stricter one is kept: Better Auth's answers may ask for none at all.
  if (!headers.has("Referrer-Policy"))
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  if (url.protocol === "https:") headers.set("Strict-Transport-Security", HSTS);
  return answer;
}
