import { describe, expect, it } from "vite-plus/test";
import { renderNonce } from "#/lib/csp-nonce";
import { withPageCache, type PageStore } from "./page-cache";
import { NONCE_HEADER, withSecurityHeaders } from "./security-headers";

const SITE = "https://arcosmos.space";
const API = "https://api.arcosmos.space";

const secured = (path: string, respond: () => Promise<Response>, site = SITE) =>
  withSecurityHeaders(new Request(`${site}${path}`), respond, API);

const html = async () =>
  new Response(`<script nonce="${renderNonce()}">start()</script>`, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });

const policy = (response: Response) => response.headers.get("content-security-policy") ?? "";
const nonceOf = (response: Response) => /'nonce-([^']+)'/.exec(policy(response))?.[1];

describe("security headers", () => {
  it("lets a page run its own inline scripts and no others", async () => {
    const response = await secured("/", html);
    const nonce = nonceOf(response);
    expect(nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(await response.text()).toContain(`nonce="${nonce}"`);
    const scripts = /script-src ([^;]*)/.exec(policy(response))?.[1];
    expect(scripts).toBe(`'self' 'nonce-${nonce}'`);
  });

  it("refuses framing on everything: pages, redirects, errors, data and sign-in", async () => {
    const answers: [string, () => Promise<Response>][] = [
      ["/connect", html],
      ["/apps/gaia", async () => Response.redirect(`${SITE}/apps/milky-way`, 301)],
      ["/nowhere", async () => new Response("no", { status: 404 })],
      [
        "/sitemap.xml",
        async () => new Response("<x/>", { headers: { "content-type": "text/xml" } }),
      ],
      ["/auth/get-session", async () => Response.json(null)],
      ["/auth/error", html],
    ];
    for (const [path, respond] of answers) {
      const response = await secured(path, respond);
      expect(policy(response), path).toContain("frame-ancestors 'none'");
      expect(response.headers.get("x-frame-options"), path).toBe("DENY");
      expect(response.headers.get("x-content-type-options"), path).toBe("nosniff");
      expect(response.headers.get("strict-transport-security"), path).toBe("max-age=31536000");
    }
  });

  it("keeps an answer's status, address and every cookie", async () => {
    const response = await secured("/auth/callback/github", async () => {
      const headers = new Headers({ location: "/api-keys" });
      headers.append("set-cookie", "a=1");
      headers.append("set-cookie", "b=2");
      return new Response(null, { status: 302, headers });
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/api-keys");
    expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  });

  it("leaves HSTS out over http, as in development", async () => {
    const response = await secured("/", html, "http://localhost:3000");
    expect(response.headers.has("strict-transport-security")).toBe(false);
  });

  it("gives a page from the page cache a nonce of its own, on every hit", async () => {
    const entries = new Map<string, Response>();
    const store: PageStore = {
      match: async (key) => entries.get(key)?.clone(),
      put: async (key, response) => void entries.set(key, response),
    };
    const seen = new Set<string>();
    for (const status of ["MISS", "HIT", "HIT"]) {
      const pending: Promise<unknown>[] = [];
      const request = new Request(`${SITE}/stars/vega`);
      const response = await withSecurityHeaders(
        request,
        () =>
          withPageCache(request, html, {
            store,
            version: "v1",
            waitUntil: (p) => void pending.push(p),
          }),
        API,
      );
      const body = await response.text();
      await Promise.all(pending);
      expect(response.headers.get("x-page-cache")).toBe(status);
      expect(response.headers.has(NONCE_HEADER)).toBe(false);
      const nonce = nonceOf(response)!;
      expect(body).toBe(`<script nonce="${nonce}">start()</script>`);
      seen.add(nonce);
    }
    expect(seen.size).toBe(3);
  });
});
