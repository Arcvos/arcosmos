// The batch resolver's server function (/apps/resolve). It relays the API's body as it is
// returned: `{ data, metadata }`, or `{ error }` (check `'error' in body`).
import { createServerFn } from "@tanstack/react-start";
import { api, apiOrigin } from "./api";

/** How many identifiers POST /objects/resolve takes in one request. */
export const BATCH_SIZE = 100;

/**
 * POST /api/v1/objects/resolve for one batch of up to 100 identifiers. The app sends a
 * longer list as several batches, one call each, so it can show its progress. A POST,
 * because a batch doesn't fit in a URL.
 */
export const resolveBatch = createServerFn({ method: "POST" })
  .validator((input: string[]) => {
    if (
      !Array.isArray(input) ||
      input.length === 0 ||
      input.length > BATCH_SIZE ||
      !input.every((s) => typeof s === "string")
    ) {
      throw new Error(`Expected 1 to ${BATCH_SIZE} identifiers.`);
    }
    return input;
  })
  .handler(async ({ data: identifiers }) => {
    const res = await api("resolve").objects.resolve.$post({ json: { identifiers } });
    // The page shows the calls it made, so a reader can repeat them against the API.
    return { origin: apiOrigin(), body: await res.json() };
  });
