// The Worker bindings the server code reads through `cloudflare:workers` (wrangler.jsonc).
// Declared by hand, so the frontend doesn't take on the whole Workers type library.
declare module "cloudflare:workers" {
  export const env: {
    /** The API Worker (service binding). Absent when the site runs without it. */
    API?: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
  };
}
