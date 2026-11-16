// The Arcosmos API's typed client (Hono RPC). Paths, parameters and response bodies are
// typed from the API's own route definitions (AppType from api/rpc), so a change to the
// API that breaks the frontend fails the frontend's type check.
//
// Server-only: server functions call the API and relay the result, so the browser never
// talks to the API directly.
import "@tanstack/react-start/server-only";
import { hc } from "hono/client";
import type { AppType } from "api/rpc";

// Locally the API is `pnpm dev:api`, on port 8787; set API_URL in .dev.vars to use
// another. Once deployed this should be a service binding instead of a URL:
// hc<AppType>('https://api', { fetch: env.API.fetch.bind(env.API) }).
const DEFAULT_API_URL = "http://localhost:8787";

/** Where the API is served, e.g. `http://localhost:8787`. */
export function apiOrigin() {
  return process.env.API_URL ?? DEFAULT_API_URL;
}

/** An identifier as a path parameter. hc doesn't encode them, and names can hold '/', '#' or '?'. */
export function identifierParam(identifier: string) {
  return { identifier: encodeURIComponent(identifier) };
}

/** The client for /api/v1. */
export function api() {
  return hc<AppType>(apiOrigin()).api.v1;
}
