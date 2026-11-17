// Server functions for the API keys page (/api-keys). Each relays the API's body as it is
// returned: `{ data, metadata }`, or `{ error }` (check `'error' in result`).
//
// Until accounts exist, a key is created with the site's own first-party key (only such a
// key may create keys), and kept in the browser that created it. It is then managed with
// itself: the browser sends the key here, and it goes on to the API as
// `Authorization: Bearer <key>`, with nothing of the site's. Every function that carries a
// key is a POST, so the key travels in a request body, never in a URL that logs or
// history would keep.
import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin, apiWithKey } from "./api";

/** A key's id and the key itself, as the browser holds them. */
export interface KeyCredentials {
  id: string;
  secret: string;
}

function credentials(input: unknown): KeyCredentials {
  const { id, secret } = (input ?? {}) as Partial<KeyCredentials>;
  if (typeof id !== "string" || typeof secret !== "string")
    throw new Error("Expected { id, secret }.");
  return { id, secret };
}

/** The API's key routes, called with the key itself, and that key's id as the path parameter. */
function asKey({ id, secret }: KeyCredentials) {
  // hc doesn't encode path parameters.
  return { route: apiWithKey(secret)["api-keys"][":id"], param: { id: encodeURIComponent(id) } };
}

/** Where the API is served, for the examples the page shows. */
export const getApiOrigin = createServerFn({ method: "GET" }).handler(() => apiOrigin());

/** POST /api/v1/api-keys, with the site's key. The body holds the new key, shown only this once. */
export const createApiKey = createServerFn({ method: "POST" })
  .validator((input: { name?: string }) => {
    const name = input?.name;
    if (name !== undefined && typeof name !== "string") throw new Error("Expected a string name.");
    return { name };
  })
  .handler(async ({ data: { name } }) => {
    const res = await api("api-keys")["api-keys"].$post({ json: name ? { name } : {} });
    return res.json();
  });

/** GET /api/v1/api-keys/{id}: the key and its usage. */
export const getApiKey = createServerFn({ method: "POST" })
  .validator(credentials)
  .handler(async ({ data }) => {
    const { route, param } = asKey(data);
    const res = await route.$get({ param });
    return res.json();
  });

/** GET /api/v1/api-keys/{id}/requests: one page of the key's requests, newest first. */
export const listApiKeyRequests = createServerFn({ method: "POST" })
  .validator((input: KeyCredentials & { cursor?: string }) => {
    const cursor = input?.cursor;
    if (cursor !== undefined && typeof cursor !== "string")
      throw new Error("Expected a string cursor.");
    return { ...credentials(input), cursor };
  })
  .handler(async ({ data: { cursor, ...key } }) => {
    const { route, param } = asKey(key);
    const query = { limit: "20", ...(cursor && { cursor }) };
    const res = await route.requests.$get({ param, query });
    return res.json();
  });

/** DELETE /api/v1/api-keys/{id}: revokes the key for good. */
export const revokeApiKey = createServerFn({ method: "POST" })
  .validator(credentials)
  .handler(async ({ data }) => {
    const { route, param } = asKey(data);
    const res = await route.$delete({ param });
    return res.json();
  });
