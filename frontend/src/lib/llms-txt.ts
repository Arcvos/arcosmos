// /llms.txt (the llmstxt.org format): what Arcosmos is and where its docs are, in markdown, for
// AI assistants and coding agents that read a site's summary before its pages. Google says it
// doesn't read the file; the pages and their structured data tell search engines the same.
// Built from the site's own lists (guides, apps, sources, star lists), as the sitemap is, so a
// new guide or app joins it by itself.
import { APPS, appPath } from "#/components/apps/app-list";
import { PUBLIC_API } from "#/components/docs/guides/examples";
import { GUIDES } from "#/components/docs/guides/guides";
import { MCP_URL } from "#/components/docs/guides/mcp-tools";
import { STAR_LISTS } from "#/components/lists/lists";
import { DATA_SOURCES } from "#/components/sources/sources";
import { SITE_NAME, SITE_OPERATOR, SITE_SUMMARY, SOURCE_REPO, siteUrl } from "./site";

/** One entry of a section: a markdown link, then what it is. */
function entry(title: string, url: string, note?: string) {
  return `- [${title}](${url})${note ? `: ${note}` : ""}`;
}

/** The file itself. */
export function llmsTxt(): string {
  return [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_SUMMARY}`,
    "",
    `Arcosmos hosts the most-used public astronomical catalogs: every source in Gaia DR3 and DR4, SIMBAD's objects and identifiers, the NASA Exoplanet Archive, and a growing set of VizieR catalogs. Its REST API, at ${PUBLIC_API}, finds an object by any name, designation or id and returns its measurements with their units, uncertainties and sources (catalog release, license and citation). It also searches stars and exoplanets, finds stars near a star or a point in 3D, runs cone searches and cross-matches positions.`,
    "",
    `Every request needs an API key, with a free plan, from ${siteUrl("/api-keys")}. Clients: TypeScript (\`@arcosmos/sdk\` on npm, also published as \`arcosmos\`), Python (\`arcosmos\` on PyPI), and an MCP server for AI assistants at ${MCP_URL}. The free apps at ${siteUrl("/apps")} are built on the same API.`,
    "",
    `Arcosmos is run by ${SITE_OPERATOR}. It is independent, not part of ESA, CDS or NASA, whose catalogs it serves with credit to each.`,
    "",
    "## Docs",
    "",
    entry(
      "API reference",
      siteUrl("/docs/api"),
      "every route, with its parameters, responses and errors",
    ),
    entry(
      "OpenAPI document",
      `${PUBLIC_API}/openapi.json`,
      "the API's description, readable without a key",
    ),
    ...GUIDES.map((guide) => entry(guide.title, siteUrl(guide.to), guide.summary)),
    "",
    "## Apps",
    "",
    ...APPS.map((app) => entry(app.title, siteUrl(appPath(app)), app.description)),
    "",
    "## Data sources",
    "",
    ...DATA_SOURCES.map((source) =>
      entry(source.title, siteUrl(String(source.to)), source.description),
    ),
    "",
    "## Optional",
    "",
    ...STAR_LISTS.map((list) => entry(list.title, siteUrl(list.to))),
    entry("About", siteUrl("/about"), "why Arcosmos was started, and what it holds to"),
    entry("Pricing", siteUrl("/pricing"), "plans and their request limits"),
    entry(
      "Terms of service",
      siteUrl("/terms"),
      "limits, what isn't allowed, and the data's own licenses",
    ),
    entry("Source code", SOURCE_REPO, "the API, the site, ingestion and the SDKs, open source"),
    "",
  ].join("\n");
}
