import { describe, expect, it } from "vite-plus/test";
import {
  PAGE_TTL_SECONDS,
  cacheableRequest,
  cacheableResponse,
  markUncacheable,
  pageKey,
  settledStatus,
  withPageCache,
  type PageStore,
} from "./page-cache";

const SITE = "https://arcosmos.space";

/** A store that keeps entries in a map, as the Cache API would at one location. */
function memoryStore(): PageStore & { entries: Map<string, Response> } {
  const entries = new Map<string, Response>();
  return {
    entries,
    match: async (key) => entries.get(key)?.clone(),
    put: async (key, response) => void entries.set(key, response),
  };
}

/** Runs withPageCache, then the work it left for after the response. */
async function serve(
  request: Request,
  render: () => Promise<Response>,
  store: PageStore,
  version = "v1",
) {
  const pending: Promise<unknown>[] = [];
  const response = await withPageCache(request, render, {
    store,
    version,
    waitUntil: (p) => void pending.push(p),
  });
  const body = await response.text();
  await Promise.all(pending);
  return { response, body };
}

const page = (body = "<p>Betelgeuse</p>", headers: Record<string, string> = {}) =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8", ...headers } });

describe("which requests the page cache serves", () => {
  it("takes a visitor's GET for a page", () => {
    expect(cacheableRequest(new Request(`${SITE}/stars/betelgeuse`))).toBe(true);
    expect(
      cacheableRequest(
        new Request(`${SITE}/apps/lookup?q=Vega`, { headers: { cookie: "theme=dark" } }),
      ),
    ).toBe(true);
  });

  it("leaves out anyone signed in, over https or http", () => {
    for (const cookie of [
      "__Secure-arcosmos.session_token=abc",
      "theme=dark; arcosmos.session_token=abc",
    ]) {
      expect(cacheableRequest(new Request(`${SITE}/`, { headers: { cookie } })), cookie).toBe(
        false,
      );
    }
  });

  it("leaves out everything but a GET for a page", () => {
    expect(cacheableRequest(new Request(`${SITE}/contact`, { method: "POST", body: "x" }))).toBe(
      false,
    );
    expect(cacheableRequest(new Request(`${SITE}/_serverFn/abc?payload=1`))).toBe(false);
    expect(cacheableRequest(new Request(`${SITE}/auth/get-session`))).toBe(false);
    expect(cacheableRequest(new Request(`${SITE}/`, { headers: { range: "bytes=0-10" } }))).toBe(
      false,
    );
  });
});

describe("which responses the page cache keeps", () => {
  it("keeps an HTML page and a permanent redirect", () => {
    expect(cacheableResponse(page())).toBe(true);
    for (const status of [301, 308]) {
      expect(
        cacheableResponse(new Response(null, { status, headers: { location: "/stars/vega" } })),
        String(status),
      ).toBe(true);
    }
  });

  it("keeps nothing else", () => {
    expect(
      cacheableResponse(new Response("{}", { headers: { "content-type": "application/json" } })),
    ).toBe(false);
    expect(
      cacheableResponse(
        new Response("<p>gone</p>", { status: 404, headers: { "content-type": "text/html" } }),
      ),
    ).toBe(false);
    expect(
      cacheableResponse(new Response(null, { status: 302, headers: { location: "/sign-in" } })),
    ).toBe(false);
    expect(cacheableResponse(page("<p/>", { "set-cookie": "a=b" }))).toBe(false);
    expect(cacheableResponse(page("<p/>", { "cache-control": "private" }))).toBe(false);
  });

  it("counts only the data's answers from the API as settled", () => {
    for (const status of [200, 300, 400, 404, 422])
      expect(settledStatus(status), String(status)).toBe(true);
    for (const status of [401, 403, 408, 429, 500, 502, 503])
      expect(settledStatus(status), String(status)).toBe(false);
  });

  it("keys a page by its URL under the deployed version", () => {
    expect(pageKey(`${SITE}/apps/lookup?q=Vega`, "abc")).toBe(
      `${SITE}/_page-cache/abc/apps/lookup?q=Vega`,
    );
  });
});

describe("a page served through the cache", () => {
  it("is rendered once, then served to the next visitor as kept", async () => {
    const store = memoryStore();
    let renders = 0;
    const render = async () => (renders++, page("<p>Vega</p>", { "cache-control": "no-cache" }));

    const first = await serve(new Request(`${SITE}/stars/vega`), render, store);
    expect(first.response.headers.get("x-page-cache")).toBe("MISS");
    const kept = store.entries.get(pageKey(`${SITE}/stars/vega`, "v1"));
    expect(kept?.headers.get("cache-control")).toBe(`public, max-age=${PAGE_TTL_SECONDS}`);

    const second = await serve(new Request(`${SITE}/stars/vega`), render, store);
    expect(renders).toBe(1);
    expect(second.response.headers.get("x-page-cache")).toBe("HIT");
    expect(second.body).toBe("<p>Vega</p>");
    // The page's own Cache-Control, not the one the entry is kept by.
    expect(second.response.headers.get("cache-control")).toBe("no-cache");
    expect(second.response.headers.get("x-page-cache-control")).toBeNull();
  });

  it("is rendered again under a new deployed version", async () => {
    const store = memoryStore();
    let renders = 0;
    const render = async () => (renders++, page());
    await serve(new Request(`${SITE}/`), render, store, "v1");
    await serve(new Request(`${SITE}/`), render, store, "v2");
    expect(renders).toBe(2);
  });

  it("isn't kept when its render was marked, as an API failure marks it", async () => {
    const store = memoryStore();
    const render = async () => {
      await Promise.resolve();
      markUncacheable("the API answered 503");
      return page("<p>The API couldn't be reached.</p>");
    };
    const { response } = await serve(new Request(`${SITE}/stars/vega`), render, store);
    expect(response.headers.get("x-page-cache")).toBe("MISS");
    expect(store.entries.size).toBe(0);
  });

  it("marks only its own render, not one running beside it", async () => {
    const store = memoryStore();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const failing = serve(
      new Request(`${SITE}/a`),
      async () => {
        await gate;
        markUncacheable("the API answered 429");
        return page("<p>a</p>");
      },
      store,
    );
    const fine = serve(
      new Request(`${SITE}/b`),
      async () => {
        release();
        return page("<p>b</p>");
      },
      store,
    );
    await Promise.all([failing, fine]);
    expect([...store.entries.keys()]).toEqual([pageKey(`${SITE}/b`, "v1")]);
  });

  it("is neither read nor kept for someone signed in", async () => {
    const store = memoryStore();
    store.entries.set(pageKey(`${SITE}/`, "v1"), page("<p>kept</p>"));
    const signedIn = new Request(`${SITE}/`, {
      headers: { cookie: "__Secure-arcosmos.session_token=abc" },
    });
    const { response, body } = await serve(signedIn, async () => page("<p>fresh</p>"), store);
    expect(response.headers.get("x-page-cache")).toBe("BYPASS");
    expect(body).toBe("<p>fresh</p>");
  });

  it("is rendered as usual when the cache can't be read or written", async () => {
    const broken: PageStore = {
      match: async () => Promise.reject(new Error("no cache here")),
      put: async () => Promise.reject(new Error("no cache here")),
    };
    const { response, body } = await serve(
      new Request(`${SITE}/`),
      async () => page("<p>ok</p>"),
      broken,
    );
    expect(response.status).toBe(200);
    expect(body).toBe("<p>ok</p>");
  });

  it("ignores a mark made outside any render", () => {
    expect(() => markUncacheable("a server function called from the browser")).not.toThrow();
  });
});
