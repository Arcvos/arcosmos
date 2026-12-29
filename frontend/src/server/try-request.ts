import { createServerFn } from "@tanstack/react-start";
import type { RawAnswer } from "#/components/home/outcome";
import { MAX_NAME } from "#/components/home/outcome";
import { api, identifierParam } from "./api";

/**
 * The home page's request box: GET /objects/{name} with the site's key, for a visitor with none.
 * What the API answered goes back as it came, an error too: its status and its body as text. The
 * API's limits per visitor hold here as in the apps. Null when nothing answered.
 */
export const sendRequest = createServerFn({ method: "GET" })
  .validator((name: string) => String(name).slice(0, MAX_NAME))
  .handler(async ({ data: name }): Promise<RawAnswer | null> => {
    try {
      const res = await api("home").objects[":identifier"].$get({ param: identifierParam(name) });
      return {
        status: res.status,
        retryAfter: res.headers.get("retry-after"),
        body: await res.text(),
      };
    } catch (err) {
      console.error("the home page's request failed", err);
      return null;
    }
  });
