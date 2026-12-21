import { createServerFn } from "@tanstack/react-start";
import { fetchSystem } from "./system-answer";

/** The star the Kepler instrument shows when the address names none. */
const DEFAULT_HOST = "TRAPPIST-1";

/**
 * What the Kepler instrument draws, for a lab's activity: the system the address's `q` names
 * (TRAPPIST-1's when it names none), and the Sun's, to set beside it. Both are
 * GET /objects/{q}/system, asked for in parallel and relayed as the API answers them.
 */
export const viewKepler = createServerFn({ method: "GET" })
  .validator((q: string) => (typeof q === "string" ? q.slice(0, 100) : ""))
  .handler(async ({ data }) => {
    const query = data.trim() || DEFAULT_HOST;
    const [host, sun] = await Promise.all([
      fetchSystem(query, "kepler"),
      fetchSystem("Sun", "kepler"),
    ]);
    return { query, host, sun };
  });
