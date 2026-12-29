// What the sign-in page takes from its address (routes/sign-in.tsx). Anyone can write that
// address and send it to someone, so neither value is trusted.

/** Any origin: only whether the path stays on it matters. */
const HERE = "https://here.invalid";

/**
 * A path on this site, read as a browser reads it, or undefined for anything that would lead
 * to another origin.
 */
export function ownPath(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith("/")) return undefined;
  try {
    const url = new URL(value, HERE);
    // What a browser would open, so nothing it reads differently is left in it.
    const path = url.pathname + url.search + url.hash;
    return url.origin === HERE && !path.startsWith("//") ? path : undefined;
  } catch {
    return undefined;
  }
}

/** Better Auth's code for a sign-in that failed. The page shows it, so only what a code can be. */
export function errorCode(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  return /^[A-Za-z0-9_-]{1,60}$/.test(value) ? value : "unknown";
}
