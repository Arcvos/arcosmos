// Server functions for the account page (/account). Each relays the API's body as it is
// returned: `{ data, metadata }`, or `{ error }` (check `'error' in result`).
//
// Like the key console's (server/api-keys.ts), they call the API with the site's key and
// the signed-in visitor's session cookie. Without one the API isn't called, and the
// answer is its own `sign_in_required` error.
import { createServerFn } from "@tanstack/react-start";
import { api } from "./api";
import { sessionCookie } from "./session";

/** GET /api/v1/account: the account, its keys, and their usage over the last 30 days. */
export const getAccount = createServerFn({ method: "GET" }).handler(async () => {
  const session = sessionCookie();
  if (!session) {
    return {
      error: { code: "sign_in_required" as const, message: "Sign in to see your account." },
    };
  }
  const res = await api("account", { session }).account.$get();
  return res.json();
});
