import { createServerFn } from "@tanstack/react-start";
import { api } from "./api";

/**
 * GET /api/v1/objects/:identifier for a name, designation or object id, relayed as the
 * API returns it: `{ data, metadata }`, or `{ error }` (check `'error' in result`).
 */
export const getObject = createServerFn({ method: "GET" })
  .validator((identifier: string) => identifier)
  .handler(async ({ data: identifier }) => {
    // hc doesn't encode path parameters, and identifiers can hold '/', '#' or '?'.
    const res = await api().objects[":identifier"].$get({
      param: { identifier: encodeURIComponent(identifier) },
    });
    return res.json();
  });
