// The site's Worker entry (wrangler.jsonc's `main`): TanStack Start's own request handler,
// as its default entry builds it, behind the page cache (server/page-cache.ts). Before it, a
// page asked for on the wrong host moves to the right one (lib/hosts.ts): the labs are on
// labs.arcosmos.space. Every answer takes the security headers (server/security-headers.ts).
import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { movedTo } from "./lib/hosts";
import { withPageCache } from "./server/page-cache";
import { withSecurityHeaders } from "./server/security-headers";

const handler = createStartHandler(defaultStreamHandler);

/** What the Worker's fetch is given after the request: its bindings, then its context. */
type WorkerArgs = [env?: unknown, ctx?: { waitUntil(promise: Promise<unknown>): void }];

async function answer(request: Request, ...args: WorkerArgs): Promise<Response> {
  if (request.method === "GET" || request.method === "HEAD") {
    const moved = movedTo(new URL(request.url));
    if (moved) return Response.redirect(moved, 301);
  }
  // Called as the Worker is (request, env, ctx), and passed on as it was before this entry.
  const render = () => (handler as (...a: unknown[]) => Promise<Response>)(request, ...args);
  const ctx = args[1];
  // Off in development, where the code changes under a running server, and wherever
  // there's no Cache API or no context to finish writing in.
  const store = (globalThis.caches as { default?: Cache } | undefined)?.default;
  if (import.meta.env.DEV || !store || !ctx) return render();
  return withPageCache(request, render, {
    store,
    version: env.CF_VERSION_METADATA?.id ?? "unversioned",
    waitUntil: (promise) => ctx.waitUntil(promise),
  });
}

export default {
  fetch: (request: Request, ...args: WorkerArgs): Promise<Response> =>
    withSecurityHeaders(
      request,
      () => answer(request, ...args),
      process.env.API_URL || "http://localhost:8787",
    ),
};
