import { describe, expect, it } from "vite-plus/test";
import { APPS, appPath } from "#/components/apps/app-list";
import { GUIDES } from "#/components/docs/guides/guides";
import { llmsTxt } from "./llms-txt";
import { SITE_SUMMARY, siteUrl } from "./site";

describe("/llms.txt", () => {
  const text = llmsTxt();
  const lines = text.split("\n");

  it("opens with the name, then what Arcosmos is, as llmstxt.org lays it out", () => {
    expect(lines[0]).toBe("# Arcosmos");
    expect(lines[2]).toBe(`> ${SITE_SUMMARY}`);
  });

  it("links every guide and every app at its own address", () => {
    for (const guide of GUIDES) expect(text).toContain(`](${siteUrl(guide.to)})`);
    for (const app of APPS) expect(text).toContain(`](${siteUrl(appPath(app))})`);
  });

  it("writes every entry as a link to an absolute address, then what it is", () => {
    const entries = lines.filter((line) => line.startsWith("- "));
    expect(entries.length).toBeGreaterThan(20);
    for (const line of entries) expect(line).toMatch(/^- \[[^\]]+\]\(https:\/\/[^)\s]+\)(: .+)?$/);
  });
});
