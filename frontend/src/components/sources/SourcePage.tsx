import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, ArrowUpRightIcon } from "lucide-react";
import { Card } from "#/components/ui/card";
import { DATA_SOURCES } from "./sources";

export type Fact = { label: string; value: React.ReactNode };

export type Endpoint = { method?: "GET" | "POST"; path: string; does: React.ReactNode };

/**
 * A data source's page: what the source is, how Arcosmos holds and uses it, the API routes
 * that draw on it, and how to credit it. The sections come as children, built from the
 * pieces below.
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
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />

      <div className="gutter mx-auto max-w-3xl">
        <header className="flex flex-col items-start gap-5 pt-[clamp(3rem,10svh,6rem)] pb-10">
          <h1 className="font-display text-[clamp(2rem,5vw,3.5rem)] leading-[0.95] font-black text-balance font-stretch-125% uppercase">
            {name}
          </h1>
          <p className="max-w-[60ch] text-lg leading-relaxed text-foreground/85">{summary}</p>
          {homepage && (
            <ExternalLink href={homepage.href} className="text-sm">
              {homepage.label}
            </ExternalLink>
          )}
        </header>

        <Card className="py-0">
          <dl className="grid gap-x-8 gap-y-5 p-5 sm:grid-cols-2">
            {facts.map((fact) => (
              <div key={fact.label} className="flex flex-col gap-1">
                <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {fact.label}
                </dt>
                <dd className="text-[15px] leading-snug">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <div className="mt-16 flex flex-col gap-14">{children}</div>

        <SourcesNav />
      </div>
    </main>
  );
}

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-[calc(var(--header-height)+1.5rem)]"
    >
      <h2
        id={`${id}-heading`}
        className="mb-5 font-display text-[clamp(1.25rem,2.5vw,1.6rem)] leading-none font-black font-stretch-125% uppercase"
      >
        {title}
      </h2>
      <div className="flex flex-col gap-4 leading-relaxed text-foreground/85">{children}</div>
    </section>
  );
}

/** A list in a section's text, numbered when the order is what it says (a ranking, steps). */
export function List({ children, ordered }: { children: React.ReactNode; ordered?: boolean }) {
  return ordered ? (
    <ol className="flex list-decimal flex-col gap-2 pl-5 marker:text-nebula-soft">{children}</ol>
  ) : (
    <ul className="flex list-disc flex-col gap-2 pl-5 marker:text-nebula-soft">{children}</ul>
  );
}

/** The look of a link to another page of the site, inside a section's text. */
export const LINK_CLASS =
  "text-nebula-soft underline-offset-4 hover:text-foreground hover:underline";

export function Code({ children }: { children: React.ReactNode }) {
  return <code className="font-mono text-[0.85em] text-nebula-soft">{children}</code>;
}

export function ExternalLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1 text-nebula-soft underline-offset-4 hover:text-foreground hover:underline ${className ?? ""}`}
    >
      {children}
      <ArrowUpRightIcon className="size-3.5 shrink-0" />
    </a>
  );
}

/** The API routes that read a source, then a pointer to the full reference. */
export function Endpoints({ items }: { items: Endpoint[] }) {
  return (
    <>
      <Card className="gap-0 py-0">
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li key={item.path} className="flex flex-col gap-1 px-4 py-3">
              <code className="font-mono text-[13px] break-all text-foreground">
                <span className="mr-2 text-nebula-soft">{item.method ?? "GET"}</span>
                {item.path}
              </code>
              <span className="text-sm leading-relaxed text-muted-foreground">{item.does}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Link
        to="/docs/api"
        className="inline-flex items-center gap-1 self-start text-sm text-nebula-soft underline-offset-4 hover:text-foreground hover:underline"
      >
        Parameters and response shapes in the API reference
        <ArrowRightIcon className="size-3.5" />
      </Link>
    </>
  );
}

/** Acknowledgement text to copy into a paper, as the source asks for it. */
export function Credit({ children }: { children: React.ReactNode }) {
  return (
    <blockquote className="rounded-r-lg border-l-2 border-nebula bg-secondary/40 px-4 py-3 text-sm leading-relaxed text-foreground/90">
      {children}
    </blockquote>
  );
}

/** Every data source, the current one marked, so readers can move between them. */
function SourcesNav() {
  return (
    <nav aria-labelledby="all-sources" className="mt-20 border-t border-border/60 pt-8">
      <h2 id="all-sources" className="mb-4 text-sm font-medium text-muted-foreground">
        Data sources
      </h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {DATA_SOURCES.map((source) => (
          <li key={source.title} className="flex">
            <Link
              to={source.to}
              className="group flex w-full flex-col gap-1 rounded-lg border border-border p-4 transition-colors hover:bg-muted/50 aria-[current=page]:border-nebula/60 aria-[current=page]:bg-secondary/40"
            >
              <span className="flex items-center justify-between gap-2 font-medium">
                {source.title}
                <ArrowRightIcon className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </span>
              <span className="text-[13px] leading-snug text-muted-foreground">
                {source.description}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
