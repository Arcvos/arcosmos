// Server functions for the key console (/api-keys). Each relays the API's body as it is
// returned: `{ data, metadata }`, or `{ error }` (check `'error' in result`).
//
// Keys belong to accounts, and only a signed-in person manages theirs. Each function calls
// the API with the site's first-party key and the visitor's session cookie
// (server/session.ts); the API checks the session and acts for its account. Without a
// session cookie the API isn't called at all, and the answer is the API's own
// `sign_in_required` error. The functions that change something are POSTs, which a
// cross-site page can't make with the visitor's cookies (they are SameSite=Lax).
import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin } from "./api";
import { sessionCookie } from "./session";

const SIGNED_OUT = {
  error: { code: "sign_in_required" as const, message: "Sign in to manage your API keys." },
};

/** The API, as the site acting for the signed-in visitor; null when no one is signed in. */
function asVisitor() {
  const session = sessionCookie();
  return session ? api("api-keys", { session }) : null;
}

function keyId(input: unknown): string {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string") throw new Error("Expected { id }.");
  return id;
}

function optionalString(value: unknown, name: string): string | undefined {
  if (value !== undefined && typeof value !== "string")
    throw new Error(`Expected a string ${name}.`);
  return value;
}

/** Where the API is served, for the examples the page shows. */
export const getApiOrigin = createServerFn({ method: "GET" }).handler(() => apiOrigin());

/** GET /api/v1/api-keys: the signed-in visitor's account's keys, newest first. */
export const listApiKeys = createServerFn({ method: "GET" }).handler(async () => {
  const client = asVisitor();
  if (!client) return SIGNED_OUT;
  const res = await client["api-keys"].$get({ query: { limit: "100" } });
  return res.json();
});

/** POST /api/v1/api-keys. The body holds the new key, shown only this once. */
export const createApiKey = createServerFn({ method: "POST" })
  .validator((input: { name?: string }) => ({ name: optionalString(input?.name, "name") }))
  .handler(async ({ data: { name } }) => {
    const client = asVisitor();
    if (!client) return SIGNED_OUT;
    const res = await client["api-keys"].$post({ json: name ? { name } : {} });
    return res.json();
  });

/** GET /api/v1/api-keys/{id}: the key and its usage. */
export const getApiKey = createServerFn({ method: "POST" })
  .validator((input: { id: string }) => ({ id: keyId(input) }))
  .handler(async ({ data: { id } }) => {
    const client = asVisitor();
    if (!client) return SIGNED_OUT;
    // hc doesn't encode path parameters.
    const res = await client["api-keys"][":id"].$get({ param: { id: encodeURIComponent(id) } });
    return res.json();
  });

/** GET /api/v1/api-keys/{id}/requests: one page of the key's requests, newest first. */
export const listApiKeyRequests = createServerFn({ method: "POST" })
  .validator((input: { id: string; cursor?: string }) => ({
    id: keyId(input),
    cursor: optionalString(input?.cursor, "cursor"),
  }))
  .handler(async ({ data: { id, cursor } }) => {
    const client = asVisitor();
    if (!client) return SIGNED_OUT;
    const query = { limit: "20", ...(cursor && { cursor }) };
    const res = await client["api-keys"][":id"].requests.$get({
      param: { id: encodeURIComponent(id) },
      query,
    });
    return res.json();
  });

/** DELETE /api/v1/api-keys/{id}: revokes the key for good. */
export const revokeApiKey = createServerFn({ method: "POST" })
  .validator((input: { id: string }) => ({ id: keyId(input) }))
  .handler(async ({ data: { id } }) => {
    const client = asVisitor();
    if (!client) return SIGNED_OUT;
    const res = await client["api-keys"][":id"].$delete({ param: { id: encodeURIComponent(id) } });
    return res.json();
  });
