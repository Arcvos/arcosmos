import { Link, createFileRoute } from "@tanstack/react-router";
import { GUIDES, GUIDES_CRUMB } from "#/components/docs/guides/guides";
import { pageHead, siteUrl } from "#/lib/site";
import { breadcrumbs } from "#/lib/structured-data";
import { LINK, LINK_PANEL } from "#/components/ui/looks";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { LinkCard } from "#/components/ui/card";
import { Code, ExternalLink, List } from "#/components/ui/prose";

export const Route = createFileRoute("/docs/guides/")({
  head: () =>
    pageHead({
      title: "Astronomy API guides: stars, exoplanets, Gaia and the sky | Arcosmos",
      description:
        "Step-by-step guides to the Arcosmos API, with examples in curl, TypeScript and Python: resolve any star by name, search exoplanets and nearby stars, cone searches and cross-matches, and Gaia DR3 and DR4.",
      canonical: siteUrl("/docs/guides"),
      structuredData: [breadcrumbs([GUIDES_CRUMB])],
    }),
  component: GuidesIndex,
});

function GuidesIndex() {
  return (
    <ContentPage>
      <PageHeading title="Guides">
        <p>
          How to do each thing the API does, with examples you can run in curl, TypeScript and
          Python. Every example's answer is real: it came from the API when the guide was written.
          The{" "}
          <Link to="/docs/api" className={LINK}>
            API reference
          </Link>{" "}
          documents every route, parameter and field.
        </p>
      </PageHeading>

      <ol className="grid gap-3 sm:grid-cols-2">
        {GUIDES.map((guide, i) => (
          <li key={guide.to} className="flex">
            <Link to={guide.to} className={LINK_PANEL}>
              <LinkCard
                as="h2"
                title={
                  <>
                    <span className="mr-2 text-muted-foreground tabular-nums">{i + 1}</span>
                    {guide.title}
                  </>
                }
              >
                {guide.summary}
              </LinkCard>
            </Link>
          </li>
        ))}
      </ol>

      <PageSection id="clients" title="Clients">
        <List>
          <li>
            <Link to="/docs/guides/typescript" className={LINK}>
              The TypeScript SDK
            </Link>
            , <Code>@arcosmos/sdk</Code>, for TypeScript and JavaScript in Node, browsers, Workers,
            Deno and Bun (
            <ExternalLink href="https://www.npmjs.com/package/@arcosmos/sdk">npm</ExternalLink>
            ).
          </li>
          <li>
            <Link to="/docs/guides/python" className={LINK}>
              The Python SDK
            </Link>
            , <Code>arcosmos</Code>, sync and async, with Astropy quantities and coordinates if you
            want them (
            <ExternalLink href="https://github.com/Arcvos/arcosmos/tree/master/packages/python-sdk#readme">
              source
            </ExternalLink>
            ).
          </li>
          <li>
            <Link to="/docs/guides/mcp" className={LINK}>
              The MCP server
            </Link>
            , for Claude, VS Code and other AI assistants, at <Code>api.arcosmos.space/mcp</Code>.
          </li>
          <li>
            Anything that speaks HTTP: the{" "}
            <a href="/docs/api/openapi.json" className={LINK}>
              OpenAPI document
            </a>{" "}
            describes every route.
          </li>
        </List>
      </PageSection>
    </ContentPage>
  );
}
