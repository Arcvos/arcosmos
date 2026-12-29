import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import COMPARISON_IMAGES from "./comparison-images.json";

/** robots.txt's groups: the crawlers each names, and its rules in order. */
function groups() {
  const text = readFileSync(join(process.cwd(), "public", "robots.txt"), "utf8");
  const found: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [, field, value] = /^([A-Za-z-]+):\s*(.*)$/.exec(line) ?? [];
    if (field === "User-agent") {
      if (!found.length || found[found.length - 1].rules.length) {
        found.push({ agents: [], rules: [] });
      }
      found[found.length - 1].agents.push(value);
    } else if (field === "Allow" || field === "Disallow") {
      found[found.length - 1].rules.push({ allow: field === "Allow", path: value });
    }
  }
  return found;
}

/** Whether a crawler may fetch a path, as RFC 9309 has it: the longest matching rule wins. */
function allowed(agent: string, path: string) {
  const all = groups();
  const group =
    all.find((g) => g.agents.includes(agent)) ?? all.find((g) => g.agents.includes("*"));
  const matching = (group?.rules ?? []).filter((rule) => {
    const pattern = rule.path.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replaceAll("*", ".*");
    return new RegExp(`^${pattern}`).test(path);
  });
  matching.sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow));
  return matching[0]?.allow ?? true;
}

describe("robots.txt", () => {
  it("opens the well-known comparisons, and no other", () => {
    const listed = groups()[0]
      .rules.filter((rule) => rule.allow)
      .map((rule) => rule.path);
    expect(listed.sort()).toEqual(
      Object.keys(COMPARISON_IMAGES)
        .map((key) => `/compare/${key}`)
        .sort(),
    );
    expect(allowed("GPTBot", "/compare")).toBe(true);
    expect(allowed("GPTBot", "/compare/sun-vs-betelgeuse")).toBe(true);
    expect(allowed("GPTBot", "/compare/hd-33761-vs-sun")).toBe(false);
  });

  it("closes the apps' queries, not the apps or the objects' pages", () => {
    expect(allowed("GPTBot", "/apps/milky-way?q=Vega")).toBe(false);
    expect(allowed("GPTBot", "/apps/system?q=TRAPPIST-1")).toBe(false);
    for (const path of ["/", "/apps/milky-way", "/stars/betelgeuse", "/systems/trappist-1"]) {
      expect(allowed("GPTBot", path), path).toBe(true);
    }
    expect(allowed("GPTBot", "/apps/hr/stars.arrow")).toBe(false);
  });

  it("lets a shared link preview whatever it leads to", () => {
    for (const agent of ["Twitterbot", "facebookexternalhit", "LinkedInBot"]) {
      expect(allowed(agent, "/apps/milky-way?q=Vega")).toBe(true);
      expect(allowed(agent, "/compare/hd-33761-vs-sun")).toBe(true);
      expect(allowed(agent, "/auth/session")).toBe(false);
    }
  });
});
