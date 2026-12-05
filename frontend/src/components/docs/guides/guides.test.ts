import { describe, expect, it } from "vite-plus/test";
import { SITE_ORIGIN } from "#/lib/site";
import { EXAMPLES, curlOf, type GuideExample } from "./examples";
import { GUIDES, guideHead } from "./guides";

describe("a guide's curl", () => {
  it("encodes the path and sends the query encoded by curl", () => {
    expect(curlOf({ path: "/objects/Proxima Centauri/nearby", query: { radius: "10 ly" } })).toBe(
      [
        "curl -G 'https://api.arcosmos.space/api/v1/objects/Proxima%20Centauri/nearby' \\",
        '  -H "Authorization: Bearer $ARCOSMOS_API_KEY" \\',
        "  --data-urlencode 'radius=10 ly'",
      ].join("\n"),
    );
  });

  it("posts a body as JSON", () => {
    expect(
      curlOf({ method: "POST", path: "/objects/resolve", body: { identifiers: ["Vega"] } }),
    ).toBe(
      [
        "curl 'https://api.arcosmos.space/api/v1/objects/resolve' \\",
        '  -H "Authorization: Bearer $ARCOSMOS_API_KEY" \\',
        '  -H "Content-Type: application/json" \\',
        `  -d '{"identifiers":["Vega"]}'`,
      ].join("\n"),
    );
  });

  it("never needs a quote of the shell's inside one", () => {
    for (const example of Object.values<GuideExample>(EXAMPLES)) {
      const { query, body } = example.request;
      for (const value of Object.values(query ?? {})) expect(value).not.toContain("'");
      expect(JSON.stringify(body ?? null)).not.toContain("'");
    }
  });
});

describe("the guides", () => {
  it("each have a page of their own under /docs/guides", () => {
    expect(new Set(GUIDES.map((g) => g.to)).size).toBe(GUIDES.length);
    for (const guide of GUIDES) expect(guide.to).toMatch(/^\/docs\/guides\/[a-z-]+$/);
  });

  it("each have a title that fits a search result, and their own canonical", () => {
    for (const guide of GUIDES) {
      const head = guideHead(guide.to);
      expect(guide.headTitle.length + " | Arcosmos".length, guide.to).toBeLessThanOrEqual(70);
      expect(head.links).toContainEqual({ rel: "canonical", href: `${SITE_ORIGIN}${guide.to}` });
    }
  });
});
