// The Worker bindings the server code reads through `cloudflare:workers` (wrangler.jsonc).
// Declared by hand, so the frontend doesn't take on the whole Workers type library.
declare module "cloudflare:workers" {
  export const env: {
    /** The API Worker (service binding). Absent when the site runs without it. */
    API?: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
    /** Email Service's send_email binding, for the contact form (server/send-contact.ts). */
    CONTACT_EMAIL?: {
      send(message: {
        from: string | { email: string; name?: string };
        to: string;
        replyTo?: string;
        subject: string;
        text: string;
      }): Promise<unknown>;
    };
    /** The contact form's rate limit, per visitor address (Workers Rate Limiting). */
    RL_CONTACT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
    /** The deployed version, part of the page cache's keys (server/page-cache.ts). */
    CF_VERSION_METADATA?: { id: string; tag: string; timestamp: string };
  };
}
