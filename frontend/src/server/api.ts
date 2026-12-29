// The Arcosmos API's typed client (Hono RPC). Paths, parameters and response bodies are
// typed from the API's own route definitions (AppType from api/rpc), so a change to the
// API that breaks the frontend fails the frontend's type check.
//
// Server-only: server functions call the API and relay the result, so the browser never
// talks to the API directly.
//
// Every API route needs a key. This site is a first-party client: it calls with its own
// key, ARCOSMOS_API_KEY, a secret (frontend/.dev.vars locally, `wrangler secret put
// ARCOSMOS_API_KEY` when deployed). `pnpm ingest client-key arcosmos-web` creates it. With
// each call it names the visitor it is for, so each visitor gets their own rate limit, and
// the app that made it, which the API records.
import "@tanstack/react-start/server-only";
import { getRequestHeader } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { hc } from "hono/client";
import type { AppType } from "api/rpc";
import { identifierOf } from "#/lib/identifiers";
import { markUncacheable, settledStatus } from "./page-cache";

// API_URL is where readers reach the API: the apps' curl examples and the reference's
// servers name it. Requests from this site go over the API service binding instead
// (wrangler.jsonc), because a Worker can't fetch another Worker on the same workers.dev
// subdomain or zone (error 1042). Locally `pnpm dev` connects the binding to the API's
// `wrangler dev` session; without the binding, requests fall back to API_URL.
const DEFAULT_API_URL = "http://localhost:8787";

/** Which of the site's apps makes a call, sent as X-Arcosmos-App and recorded with the request. */
export type AppLabel =
  | "home"
  | "lookup"
  | "system"
  | "resolve"
  | "milky-way"
  | "sizes"
  | "scale"
  | "kepler"
  | "magnitudes"
  | "planets"
  | "hr"
  | "habitable-zone"
  | "constellations"
  | "lists"
  | "classroom"
  | "sitemap"
  | "api-keys"
  | "account"
  | "billing";

/** Where readers reach the API, e.g. `http://localhost:8787`. */
export function apiOrigin() {
  return process.env.API_URL ?? DEFAULT_API_URL;
}

/**
 * A request to the API: over the service binding when there is one, else to its URL. An
 * answer that isn't the data's (a refusal, a rate limit, a failure, or none at all) keeps
 * the page being rendered out of the page cache (server/page-cache.ts).
 */
export const apiFetch: typeof fetch = async (input, init) => {
  try {
    const res = await (env.API ? env.API.fetch(input, init) : fetch(input, init));
    if (!settledStatus(res.status)) markUncacheable(`the API answered ${res.status}`);
    return res;
  } catch (err) {
    markUncacheable("the API couldn't be reached");
    throw err;
  }
};

/**
 * An identifier as a path parameter. hc doesn't encode them, and names can hold '/', '#' or
 * '?'. A bare number goes as the HIP or Gaia DR3 designation it stands for (identifierOf).
 */
export function identifierParam(identifier: string) {
  return { identifier: encodeURIComponent(identifierOf(identifier)) };
}

/** The site's own API key. */
function siteKey(): string {
  const key = process.env.ARCOSMOS_API_KEY;
  if (!key) {
    throw new Error(
      "ARCOSMOS_API_KEY is not set. Create the site's key with `pnpm ingest client-key arcosmos-web` " +
        "and put it in frontend/.dev.vars (or `wrangler secret put ARCOSMOS_API_KEY` when deployed).",
    );
  }
  return key;
}

/** A client for the API's routes, with the headers api() and classroomApi() send. */
function client(app: AppLabel, session: string | undefined) {
  const headers: Record<string, string> = {
    authorization: `Bearer ${siteKey()}`,
    "x-arcosmos-app": app,
  };
  // The visitor's address, as Cloudflare saw it. Absent in local development, where the
  // API then counts every visitor as one.
  const visitor = getRequestHeader("cf-connecting-ip");
  if (visitor) headers["x-arcosmos-visitor"] = visitor;
  if (session) headers["x-arcosmos-session"] = session;
  return hc<AppType>(apiOrigin(), { headers, fetch: apiFetch });
}

/**
 * The client for /api/v1, calling with the site's key for the visitor of the current
 * request. Call it inside a server function, where that request is known.
 *
 * `session` is the signed-in visitor's session cookie (server/session.ts), for the routes
 * that manage their account's keys. The API checks it; it is sent as it came.
 */
export function api(app: AppLabel, { session }: { session?: string } = {}) {
  return client(app, session).api.v1;
}

/**
 * The client for /classroom: classes, assignments and what students answer
 * (api/src/classroom/). These routes are this site's alone, and no part of the public API.
 */
export function classroomApi({ session }: { session?: string } = {}) {
  return client("classroom", session).classroom;
}

/**
 * What classroomApi() gives. Named here, not where it's used: a type derived from the function
 * there would keep this module in the browser's build (AGENTS.md, under `vp build`).
 */
export type ClassroomApi = ReturnType<typeof classroomApi>;

/**
 * The client for /billing: buying an API plan through Stripe (api/src/billing/). These
 * routes are this site's alone, and no part of the public API.
 */
export function billingApi({ session }: { session?: string } = {}) {
  return client("billing", session).billing;
}

/**
 * The client for /survey: how someone found Arcosmos, asked at their first key
 * (api/src/survey/). These routes are this site's alone, and no part of the public API.
 */
export function surveyApi({ session }: { session?: string } = {}) {
  return client("api-keys", session).survey;
}

/**
 * The client for /account/deletion: deleting the signed-in person's account
 * (api/src/account/). This site's alone, and no part of the public API.
 */
export function deletionApi({ session }: { session?: string } = {}) {
  return client("account", session).account.deletion;
}

/** What billingApi() gives, named here for the same reason as ClassroomApi. */
export type BillingApi = ReturnType<typeof billingApi>;
