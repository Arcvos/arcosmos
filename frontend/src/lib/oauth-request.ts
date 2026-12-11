// An app's request to connect to someone's account, as an MCP client makes it at the API's
// /mcp (api/src/oauth.ts). The API sends the browser to the site's sign-in or consent page
// with the request signed: its parameters, an expiry, and a signature over them.
//
// The pages receive it as one parameter, `oauth`, holding the request's query exactly as
// signed (routes/oauth/ moves it there). Spread over the page's own query, the router would
// rewrite it on load: it re-encodes values it reads as JSON, and turns a repeated key
// (`ba_param`, one per signed parameter) into a JSON array, which breaks the signature. One
// opaque string survives as sent. The pages send it back as `oauth_query`, and the API
// checks the signature before anything else.

/** The search parameter that carries the signed request to /sign-in and /connect. */
export const OAUTH_PARAM = "oauth";

/** The parameters the signature adds, which aren't part of the app's own request. */
const SIGNING_PARAMS = ["sig", "exp", "ba_iat", "ba_param", "ba_pl"];

export interface ConnectRequest {
  /** The request as signed, for the API to check: sent back as `oauth_query`. */
  query: string;
  /** The app: a URL for one that publishes its metadata, else an id the API gave it. */
  clientId: string;
  /** Where the app has the browser sent back, or null if it isn't a URL. */
  redirectUri: URL | null;
  /** What the app asks to be allowed. */
  scopes: string[];
  /** When the signed request stops being accepted. */
  expiresAt: Date | null;
  /** Whether the app asked for the person to sign in again, even if they are (prompt=login). */
  signInAgain: boolean;
}

/** The signed request a page was given, or null if it has none or it isn't one. */
export function connectRequestOf(oauth: unknown): ConnectRequest | null {
  if (typeof oauth !== "string" || oauth.length > 8192) return null;
  const params = new URLSearchParams(oauth);
  const clientId = params.get("client_id");
  if (!params.get("sig") || !clientId) return null;
  const exp = Number(params.get("exp"));
  return {
    query: oauth,
    clientId,
    redirectUri: urlOf(params.get("redirect_uri")),
    scopes: (params.get("scope") ?? "").split(" ").filter(Boolean),
    expiresAt: Number.isFinite(exp) && exp > 0 ? new Date(exp * 1000) : null,
    signInAgain: promptsOf(params).includes("login"),
  };
}

/** A page's address with the signed request in it: `/sign-in?oauth=…`. */
export function withRequest(path: "/sign-in" | "/connect", query: string): string {
  return `${path}?${new URLSearchParams({ [OAUTH_PARAM]: query })}`;
}

/**
 * The app's request as it made it, to the authorization endpoint again: what a person
 * already signed in continues with, and where signing in returns to. A request to sign in
 * again is left out, since this follows a sign-in.
 */
export function authorizeAgain(request: ConnectRequest): string {
  const params = new URLSearchParams(request.query);
  for (const name of SIGNING_PARAMS) params.delete(name);
  const prompts = promptsOf(params).filter((prompt) => prompt !== "login");
  if (prompts.length) params.set("prompt", prompts.join(" "));
  else params.delete("prompt");
  return `/auth/oauth2/authorize?${params}`;
}

/** The app as a person can recognize it: the host its metadata is published at, if any. */
export function clientHost(clientId: string): string | null {
  const url = urlOf(clientId);
  return url?.protocol === "https:" ? url.host : null;
}

/** Where the app sends the browser back, in words. */
export function returnsTo(redirectUri: URL | null): string | null {
  if (!redirectUri) return null;
  const { hostname, protocol } = redirectUri;
  if (hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]") {
    return "an app on this computer";
  }
  return protocol === "https:" || protocol === "http:"
    ? redirectUri.host
    : `the app (${protocol}//)`;
}

function promptsOf(params: URLSearchParams): string[] {
  return (params.get("prompt") ?? "").split(" ").filter(Boolean);
}

function urlOf(value: string | null): URL | null {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}
