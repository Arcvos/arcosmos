// The page cache: pages the site renders for visitors who aren't signed in, kept in the
// Workers Cache API (caches.default) for PAGE_TTL_SECONDS at each Cloudflare location. A
// crowd on one shared page then costs one render per location every few minutes, not one
// per visitor, and neither the API nor the database sees it. src/server.ts wraps every
// request in withPageCache.
//
// - **What is kept.** A GET's HTML page answered 200, or a permanent redirect (301, 308),
//   with no cookie set. Never a server function's call, sign-in, or anything else that
//   isn't HTML (the arrow relays, the sitemap).
// - **Who is served from it.** Visitors without a session cookie. A signed-in visitor's
//   requests neither read nor fill it.
// - **What keeps a page out** (markUncacheable): a render that read the session cookie, and
//   a render during which an API call failed or was refused (a 429, a 5xx, no answer). Apps
//   show API errors on a page that is still a 200, and that error must not be served to
//   everyone. Every page's loaders finish before it renders (none defers data), so its calls
//   run inside the render withPageCache watches. A page that defers data would need its
//   later calls checked too.
// - **The key** is the page's URL under the deployed version (CF_VERSION_METADATA), so a
//   deploy never serves a page whose scripts the new version no longer has.
// - **The nonce** in a page's inline scripts (server/security-headers.ts) is kept beside it,
//   and each hit gets its own response's in its place.
// - **Freshness.** A page may show data up to PAGE_TTL_SECONDS older than the API's.
//
// Off in development (`vp dev`), where code changes under a running server. X-Page-Cache
// says HIT, MISS or BYPASS.
import { AsyncLocalStorage } from "node:async_hooks";
import { renderNonce } from "#/lib/csp-nonce";
import { NONCE_HEADER } from "./security-headers";

/** How long a location keeps a page. */
export const PAGE_TTL_SECONDS = 600;

export const PAGE_CACHE_HEADER = "X-Page-Cache";

/** The page's own Cache-Control, kept beside the one the cache entry needs. */
const ORIGINAL_CACHE_CONTROL = "X-Page-Cache-Control";

/** The session cookies Better Auth sets (server/session.ts), over https and over http. */
const SESSION_COOKIE = /(^|;\s*)(__Secure-)?arcosmos\.session_token=/;

/** Paths that are never pages: server function calls and sign-in. */
const NOT_PAGES = ["/_serverFn", "/auth/"];

interface Render {
  /** Why the page may not be kept, once something in its render said so. */
  uncacheable: string | null;
}

/**
 * The render each request is in. Kept on the global object, not in this module: the build
 * puts one copy of this module in the Worker's entry and another in the chunk the server
 * functions share, and a mark made through the second must reach the store the first runs.
 */
const RENDERS = Symbol.for("arcosmos.page-cache.renders");
const renders: AsyncLocalStorage<Render> = ((
  globalThis as { [RENDERS]?: AsyncLocalStorage<Render> }
)[RENDERS] ??= new AsyncLocalStorage<Render>());

/**
 * Keeps the page being rendered out of the cache, saying why. Does nothing outside a
 * render (a server function called from the browser).
 */
export function markUncacheable(reason: string): void {
  const render = renders.getStore();
  if (render && !render.uncacheable) render.uncacheable = reason;
}

/**
 * Whether an API status is the data's answer, which any visitor would get, rather than
 * one about this request: refused (401, 403), rate limited (429), timed out or failed (5xx).
 * A 300, 400, 404 or 422 is the same for everyone who asks.
 */
export function settledStatus(status: number): boolean {
  return status < 500 && status !== 401 && status !== 403 && status !== 408 && status !== 429;
}

/** Whether a request may be answered from the cache, and its page kept. */
export function cacheableRequest(request: Request): boolean {
  if (request.method !== "GET" || request.headers.has("range")) return false;
  if (SESSION_COOKIE.test(request.headers.get("cookie") ?? "")) return false;
  const { pathname } = new URL(request.url);
  return !NOT_PAGES.some((prefix) => pathname.startsWith(prefix));
}

/** Whether a response may be kept: an HTML page or a permanent redirect, setting no cookie. */
export function cacheableResponse(response: Response): boolean {
  if (response.headers.has("set-cookie")) return false;
  if (/no-store|private/i.test(response.headers.get("cache-control") ?? "")) return false;
  if (response.status === 301 || response.status === 308) return true;
  return response.status === 200 && /^text\/html/i.test(response.headers.get("content-type") ?? "");
}

/** The cache key for a page: its URL under the deployed version. */
export function pageKey(url: string, version: string): string {
  const { origin, pathname, search } = new URL(url);
  return `${origin}/_page-cache/${encodeURIComponent(version)}${pathname}${search}`;
}

/** What withPageCache needs of the Cache API, so tests can pass their own. */
export interface PageStore {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
}

export interface PageCacheOptions {
  store: PageStore;
  /** The deployed version (CF_VERSION_METADATA's id). */
  version: string;
  /** Keeps the Worker alive for work after the response (ExecutionContext.waitUntil). */
  waitUntil: (promise: Promise<unknown>) => void;
}

function withHeader(response: Response, name: string, value: string): Response {
  const headers = new Headers(response.headers);
  headers.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** The entry for a page: its body and headers, with a Cache-Control the Cache API keeps it by. */
function entryOf(response: Response, body: ArrayBuffer): Response {
  const headers = new Headers(response.headers);
  const original = headers.get("cache-control");
  if (original) headers.set(ORIGINAL_CACHE_CONTROL, original);
  const nonce = renderNonce();
  if (nonce) headers.set(NONCE_HEADER, nonce);
  headers.set("cache-control", `public, max-age=${PAGE_TTL_SECONDS}`);
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * A kept page as served: its own Cache-Control back, marked a hit, and this response's nonce
 * wherever the page has the one it was rendered with.
 */
async function servedFrom(entry: Response): Promise<Response> {
  const headers = new Headers(entry.headers);
  const original = headers.get(ORIGINAL_CACHE_CONTROL);
  headers.delete(ORIGINAL_CACHE_CONTROL);
  if (original) headers.set("cache-control", original);
  else headers.delete("cache-control");
  headers.set(PAGE_CACHE_HEADER, "HIT");
  const kept = headers.get(NONCE_HEADER);
  headers.delete(NONCE_HEADER);
  const nonce = renderNonce();
  const body =
    kept && nonce && entry.body ? (await entry.text()).replaceAll(kept, nonce) : entry.body;
  return new Response(body, { status: entry.status, statusText: entry.statusText, headers });
}

/**
 * Answers a request from the page cache, or renders it and keeps the page when it may be
 * kept. The cache is only an optimization: when it can't be read or written, the request is
 * rendered as if it weren't there.
 */
export async function withPageCache(
  request: Request,
  render: () => Promise<Response>,
  { store, version, waitUntil }: PageCacheOptions,
): Promise<Response> {
  if (!cacheableRequest(request)) return withHeader(await render(), PAGE_CACHE_HEADER, "BYPASS");

  const key = pageKey(request.url, version);
  try {
    const hit = await store.match(key);
    if (hit) return await servedFrom(hit);
  } catch (err) {
    console.error("page cache: read failed", err);
  }

  const state: Render = { uncacheable: null };
  const response = await renders.run(state, render);
  if (!cacheableResponse(response)) return withHeader(response, PAGE_CACHE_HEADER, "BYPASS");

  const copy = response.clone();
  waitUntil(
    (async () => {
      // The whole body first: the page streams, and the entry is written once it has ended.
      const body = await copy.arrayBuffer();
      if (state.uncacheable) return;
      await store.put(key, entryOf(copy, body));
    })().catch((err) => console.error("page cache: write failed", err)),
  );
  return withHeader(response, PAGE_CACHE_HEADER, "MISS");
}
