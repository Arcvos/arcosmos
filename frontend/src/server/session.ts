// The signed-in visitor's session, as server functions see it: the session cookie Better
// Auth set on this site (api/src/auth.ts, cookie prefix `arcosmos`). Its value goes to the
// API untouched, as X-Arcosmos-Session, and the API checks it.
import "@tanstack/react-start/server-only";
import { getRequestHeader } from "@tanstack/react-start/server";
import { markUncacheable } from "./page-cache";

// Over https Better Auth adds the __Secure- prefix; locally, over http, it doesn't.
const SESSION_COOKIES = ["__Secure-arcosmos.session_token", "arcosmos.session_token"];

/**
 * The session cookie's value exactly as the browser sent it, or null when there is none. A
 * page that asks is about who is visiting, so it is kept out of the page cache, signed in
 * or not (server/page-cache.ts).
 */
export function sessionCookie(): string | null {
  markUncacheable("it reads the session");
  const header = getRequestHeader("cookie");
  if (!header) return null;
  const cookies = new Map<string, string>();
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at > 0) cookies.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  for (const name of SESSION_COOKIES) {
    const value = cookies.get(name);
    if (value) return value;
  }
  return null;
}
