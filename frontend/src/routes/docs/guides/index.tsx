import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon, ArrowUpRightIcon } from "lucide-react";
import { GUIDES, GUIDES_CRUMB } from "#/components/docs/guides/guides";
import { LINK_CLASS } from "#/components/docs/guides/GuidePage";
import { pageHead, siteUrl } from "#/lib/site";
import { breadcrumbs } from "#/lib/structured-data";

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
    <main className="pt-(--header-height) pb-24">
      <div className="gutter mx-auto flex max-w-4xl flex-col gap-12 pt-[clamp(2rem,6svh,4rem)]">
        <header className="flex flex-col gap-5">
          <h1 className="font-display text-[clamp(1.9rem,4.5vw,3.25rem)] leading-[0.98] font-black text-balance uppercase font-stretch-125%">
            Guides
          </h1>
          <p className="max-w-[65ch] text-lg leading-relaxed text-foreground/85">
            How to do each thing the API does, with examples you can run in curl, TypeScript and
            Python. Every example's answer is real: it came from the API when the guide was written.
            The{" "}
            <Link to="/docs/api" className={LINK_CLASS}>
              API reference
            </Link>{" "}
            documents every route, parameter and field.
          </p>
        </header>

        <ol className="grid gap-3 sm:grid-cols-2">
          {GUIDES.map((guide, i) => (
            <li key={guide.to} className="flex">
              <Link
                to={guide.to}
                className="group flex w-full flex-col gap-1.5 rounded-lg border border-border p-5 transition-colors hover:bg-muted/50"
              >
                <span className="flex items-center justify-between gap-2 font-medium">
                  <span>
                    <span className="mr-2 font-mono text-xs text-muted-foreground">{i + 1}</span>
                    {guide.title}
                  </span>
                  <ArrowRightIcon className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </span>
                <span className="text-sm leading-snug text-muted-foreground">{guide.summary}</span>
              </Link>
            </li>
          ))}
        </ol>

        <section aria-labelledby="clients" className="flex flex-col gap-3">
          <h2
            id="clients"
            className="font-display text-xl font-black tracking-wide uppercase font-stretch-125%"
          >
            Clients
          </h2>
          <ul className="flex flex-col gap-2 text-foreground/85">
            <li>
              <Link to="/docs/guides/typescript" className={LINK_CLASS}>
                The TypeScript SDK
              </Link>
              , <code className="font-mono text-[0.9em]">@arcosmos/sdk</code>, for TypeScript and
              JavaScript in Node, browsers, Workers, Deno and Bun (
              <a
                href="https://www.npmjs.com/package/@arcosmos/sdk"
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-1 ${LINK_CLASS}`}
              >
                npm
                <ArrowUpRightIcon className="size-3.5" />
              </a>
              ).
            </li>
            <li>
              <Link to="/docs/guides/python" className={LINK_CLASS}>
                The Python SDK
              </Link>
              , <code className="font-mono text-[0.9em]">arcosmos</code>, sync and async, with
              Astropy quantities and coordinates if you want them (
              <a
                href="https://github.com/Arcvos/arcosmos/tree/master/packages/python-sdk#readme"
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-1 ${LINK_CLASS}`}
              >
                source
                <ArrowUpRightIcon className="size-3.5" />
              </a>
              ).
            </li>
            <li>
              <Link to="/docs/guides/mcp" className={LINK_CLASS}>
                The MCP server
              </Link>
              , for Claude, VS Code and other AI assistants, at{" "}
              <code className="font-mono text-[0.9em]">api.arcosmos.space/mcp</code>.
            </li>
            <li>
              Anything that speaks HTTP: the{" "}
              <a href="/docs/api/openapi.json" className={LINK_CLASS}>
                OpenAPI document
              </a>{" "}
              describes every route.
            </li>
          </ul>
        </section>
      </div>
    </main>
  );
}
