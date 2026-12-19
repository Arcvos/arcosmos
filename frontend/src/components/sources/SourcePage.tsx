import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import { Method } from "#/components/docs/http";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { Card, LinkCard } from "#/components/ui/card";
import { Facts, type Fact } from "#/components/ui/facts";
import { LINK, LINK_PANEL } from "#/components/ui/looks";
import { ExternalLink } from "#/components/ui/prose";
import { DATA_SOURCES } from "./sources";

export type { Fact };

export type Endpoint = { method?: "GET" | "POST"; path: string; does: React.ReactNode };

/**
 * A data source's page: what the source is, how Arcosmos holds and uses it, the API routes
 * that draw on it, and how to credit it. The sections come as children: PageSections, and the
 * Endpoints below.
 */
export function SourcePage({
  name,
  summary,
  homepage,
  facts,
  children,
}: {
  name: string;
  summary: React.ReactNode;
  /** The source's own site, when it has one. */
  homepage?: { href: string; label: string };
  facts: Fact[];
  children: React.ReactNode;
}) {
  return (
    <ContentPage width="text">
      <div className="flex flex-col gap-8">
        <PageHeading
          eyebrow={
            <Link to="/sources" className={LINK}>
              Data sources
            </Link>
          }
          title={name}
        >
          <p>{summary}</p>
          {homepage && (
            <ExternalLink href={homepage.href} className="self-start text-sm">
              {homepage.label}
            </ExternalLink>
          )}
        </PageHeading>
        <Card>
          <Facts facts={facts} columns={2} className="gap-x-8 gap-y-5 max-sm:grid-cols-1" />
        </Card>
      </div>
      {children}
      <SourcesNav />
    </ContentPage>
  );
}

/** The API routes that read a source, then a pointer to the full reference. */
export function Endpoints({ items }: { items: Endpoint[] }) {
  return (
    <>
      <Card flush>
        <ul className="divide-y">
          {items.map((item) => (
            <li key={item.path} className="flex flex-col gap-1.5 px-5 py-4">
              <div className="flex items-start gap-3">
                <Method method={item.method ?? "GET"} />
                <code className="font-mono text-sm break-all text-foreground">{item.path}</code>
              </div>
              <span className="leading-relaxed text-muted-foreground">{item.does}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Link
        to="/docs/api"
        className={cn(LINK, "inline-flex items-center gap-1 self-start text-sm")}
      >
        Parameters and response shapes in the API reference
        <ArrowRightIcon className="size-3.5" />
      </Link>
    </>
  );
}

/** Every data source, the current one marked, so readers can move between them. */
function SourcesNav() {
  return (
    <nav aria-labelledby="all-sources" className="flex flex-col gap-4 border-t pt-8">
      <h2 id="all-sources" className="text-md font-semibold">
        Data sources
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {DATA_SOURCES.map((source) => (
          <li key={source.title} className="flex">
            <Link to={source.to} className={cn(LINK_PANEL, "aria-[current=page]:border-nebula/60")}>
              <LinkCard as="span" title={source.title}>
                {source.description}
              </LinkCard>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
