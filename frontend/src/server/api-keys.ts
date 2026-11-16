// Server functions for the API keys page (/api-keys). Each relays the API's body as it is
// returned: `{ data, metadata }`, or `{ error }` (check `'error' in result`).
//
// Until accounts exist, keys live in the browser that created them, and a key is managed
// with itself: the browser sends the key here, and it goes on to the API as
// `Authorization: Bearer <key>`. Every function that carries a key is a POST, so the key
// travels in a request body, never in a URL that logs or history would keep.
import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin } from "./api";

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

/** The API call for one key: its id as a path parameter, and the key as a bearer token. */
function asKey({ id, secret }: KeyCredentials) {
  // hc doesn't encode path parameters.
  return [
    { param: { id: encodeURIComponent(id) } },
    { headers: { authorization: `Bearer ${secret}` } },
  ] as const;
}

/** Where the API is served, for the examples the page shows. */
export const getApiOrigin = createServerFn({ method: "GET" }).handler(() => apiOrigin());

/** POST /api/v1/api-keys. The body holds the new key, shown only this once. */
export const createApiKey = createServerFn({ method: "POST" })
  .validator((input: { name?: string }) => {
    const name = input?.name;
    if (name !== undefined && typeof name !== "string") throw new Error("Expected a string name.");
    return { name };
  })
  .handler(async ({ data: { name } }) => {
    const res = await api()["api-keys"].$post({ json: name ? { name } : {} });
    return res.json();
  });

/** GET /api/v1/api-keys/{id}: the key and its usage. */
export const getApiKey = createServerFn({ method: "POST" })
  .validator(credentials)
  .handler(async ({ data }) => {
    const res = await api()["api-keys"][":id"].$get(...asKey(data));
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
    const [args, options] = asKey(key);
    const query = { limit: "20", ...(cursor && { cursor }) };
    const res = await api()["api-keys"][":id"].requests.$get({ ...args, query }, options);
    return res.json();
  });

/** DELETE /api/v1/api-keys/{id}: revokes the key for good. */
export const revokeApiKey = createServerFn({ method: "POST" })
  .validator(credentials)
  .handler(async ({ data }) => {
    const res = await api()["api-keys"][":id"].$delete(...asKey(data));
    return res.json();
  });
