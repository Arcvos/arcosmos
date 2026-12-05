import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { ArrowUpRightIcon, CircleAlertIcon, PlayIcon, RotateCwIcon } from "lucide-react";
import { CopyButton } from "#/components/apps/CopyButton";
import { Markdown } from "#/components/docs/Markdown";
import { curlOf } from "#/components/docs/curl";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { pageHead, siteUrl } from "#/lib/site";
import { breadcrumbs } from "#/lib/structured-data";
import { apiReference } from "#/server/docs";

const PROSE = "flex flex-col gap-3 text-sm leading-relaxed text-muted-foreground";

// The API reference, written out on the server from the API's OpenAPI document: every
// route, its parameters and its responses, in the page's HTML for search engines and for
// readers without JavaScript. Scalar's interactive reference (/docs/api/interactive) is
// where a reader tries a request; each route links to its place there.
export const Route = createFileRoute("/docs/api/")({
  loader: () => apiReference(),
  head: () =>
    pageHead({
      title: "API reference: an astronomy API for stars, exoplanets and the sky | Arcosmos",
      description:
        "Every endpoint of the Arcosmos API: resolve any star or galaxy by name, search the nearest stars and exoplanets, cone searches and cross-matches, and catalog records, with parameters, responses and examples.",
      canonical: siteUrl("/docs/api"),
      structuredData: [breadcrumbs([{ name: "API reference", url: siteUrl("/docs/api") }])],
    }),
  component: ReferencePage,
  errorComponent: ReferenceUnreachable,
});

type Reference = Awaited<ReturnType<typeof apiReference>>;
type Operation = Reference["groups"][number]["operations"][number];
type Response = Operation["responses"][number];

/** A tag's anchor: "API keys" is `api-keys`. */
function tagSlug(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

/**
 * Where a route is in the interactive reference, by Scalar's own anchors
 * (`api-1/tag/objects/GET/objects/{identifier}`). Should Scalar change them, the link still
 * opens its reference, at the top.
 */
function interactiveHref(op: Operation) {
  return `/docs/api/interactive#api-1/tag/${tagSlug(op.tag)}/${op.method}${op.path}`;
}

function ReferencePage() {
  const reference = Route.useLoaderData();
  return (
    <main className="pt-(--header-height) pb-24">
      <div className="gutter mx-auto grid max-w-7xl gap-12 pt-[clamp(2rem,6svh,4rem)] lg:grid-cols-[13rem_minmax(0,1fr)]">
        <Contents reference={reference} />
        <div className="flex min-w-0 max-w-4xl flex-col gap-16">
          <Introduction reference={reference} />
          {reference.groups.map((group) => (
            <section
              key={group.name}
              id={tagSlug(group.name)}
              className="flex scroll-mt-24 flex-col gap-10"
            >
              <header className="flex flex-col gap-3">
                <h2 className="font-display text-2xl font-black tracking-wide uppercase font-stretch-125%">
                  {group.name}
                </h2>
                {group.description && <Markdown text={group.description} className={PROSE} />}
              </header>
              {group.operations.map((op) => (
                <OperationEntry key={op.id} op={op} />
              ))}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}

/** The routes by tag, beside the reference on a wide screen. */
function Contents({ reference }: { reference: Reference }) {
  return (
    <nav aria-label="API reference" className="hidden lg:block">
      <div className="sticky top-[calc(var(--header-height)+1.5rem)] flex max-h-[calc(100svh-var(--header-height)-3rem)] flex-col gap-5 overflow-y-auto pr-2 text-sm">
        <Link to="/docs/guides" className="text-muted-foreground hover:text-foreground">
          Guides
        </Link>
        <a href="#introduction" className="text-muted-foreground hover:text-foreground">
          Introduction
        </a>
        {reference.groups.map((group) => (
          <div key={group.name} className="flex flex-col gap-1.5">
            <a
              href={`#${tagSlug(group.name)}`}
              className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase hover:text-foreground"
            >
              {group.name}
            </a>
            <ul className="flex flex-col gap-1">
              {group.operations.map((op) => (
                <li key={op.id}>
                  <a href={`#${op.id}`} className="block text-foreground/75 hover:text-foreground">
                    {op.summary}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

function Introduction({ reference }: { reference: Reference }) {
  const curl = curlOf(new URL(reference.server).origin, "/objects/Betelgeuse");
  return (
    <header id="introduction" className="flex scroll-mt-24 flex-col gap-6">
      <div className="flex flex-col gap-4">
        <p className="text-xs font-medium tracking-[0.16em] text-nebula-soft uppercase">Docs</p>
        <h1 className="font-display text-[clamp(1.9rem,4.5vw,3.25rem)] leading-[0.98] font-black text-balance uppercase font-stretch-125%">
          API reference
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{reference.title}</span>
          <Badge variant="secondary" className="font-mono text-[11px]">
            {reference.version}
          </Badge>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <a href="/docs/api/interactive">
            <PlayIcon data-icon="inline-start" />
            Try requests
          </a>
        </Button>
        <Button asChild variant="outline">
          <Link to="/api-keys">Get an API key</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/docs/guides">Guides</Link>
        </Button>
        <Button asChild variant="ghost">
          <a href="/docs/api/openapi.json">
            OpenAPI document
            <ArrowUpRightIcon data-icon="inline-end" />
          </a>
        </Button>
      </div>
      <Markdown text={reference.introduction} className={`${PROSE} text-base`} />
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">
          Every route is under{" "}
          <code className="font-mono text-[0.85em] text-foreground/90">{reference.server}</code>. A
          first request, with your key in{" "}
          <code className="font-mono text-[0.85em]">ARCOSMOS_API_KEY</code>:
        </p>
        <div className="flex items-start gap-2 rounded-lg border border-border bg-void p-3">
          <code className="flex-1 font-mono text-xs leading-5 break-all text-foreground/90">
            {curl}
          </code>
          <CopyButton text={curl} label="Copy as curl" />
        </div>
      </div>
      {reference.common.length > 0 && (
        <section id="errors" className="flex scroll-mt-24 flex-col gap-2">
          <Part title="Errors every route can give">
            <Responses responses={reference.common} />
          </Part>
          <p className="text-xs text-muted-foreground">
            Each route below lists its other responses. An error is{" "}
            <code className="font-mono text-foreground/85">
              {"{ error: { code, message, details? } }"}
            </code>
            , and each error code declares its exact details.
          </p>
        </section>
      )}
    </header>
  );
}

/** One route: what it does, its parameters, its body and its responses. */
function OperationEntry({ op }: { op: Operation }) {
  return (
    <article id={op.id} className="flex scroll-mt-24 flex-col gap-5 border-t border-border/60 pt-8">
      <div className="flex flex-col gap-3">
        <h3 className="text-lg font-semibold text-foreground">{op.summary}</h3>
        <div className="flex items-start gap-2 rounded-lg border border-border bg-background/50 p-2.5">
          <span className="mt-px shrink-0 rounded-sm bg-primary px-1.5 py-0.5 font-mono text-[10px] leading-4 font-medium text-primary-foreground">
            {op.method}
          </span>
          <code className="flex-1 font-mono text-xs leading-5 break-all text-foreground/90">
            /api/v1{op.path}
          </code>
          <a
            href={interactiveHref(op)}
            className="shrink-0 text-xs text-nebula-soft hover:underline"
          >
            Try it
          </a>
        </div>
      </div>
      {op.description && <Markdown text={op.description} className={PROSE} />}

      {op.parameters.length > 0 && (
        <Part title="Parameters">
          <dl className="flex flex-col divide-y divide-border/60 rounded-lg border border-border/60">
            {op.parameters.map((p) => (
              <div key={`${p.in}:${p.name}`} className="flex flex-col gap-1.5 px-4 py-3">
                <dt className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <code className="font-mono text-[13px] font-medium text-foreground">
                    {p.name}
                  </code>
                  <span className="font-mono text-xs text-muted-foreground">{p.type}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.in === "path" ? "in the path" : "query"}
                    {p.required ? ", required" : ""}
                  </span>
                </dt>
                <dd className="flex flex-col gap-1.5">
                  {p.description && <Markdown text={p.description} className={PROSE} />}
                  {(p.example !== null || p.default !== null) && (
                    <p className="text-xs text-muted-foreground">
                      {p.example !== null && (
                        <>
                          Example <code className="font-mono text-foreground/85">{p.example}</code>
                        </>
                      )}
                      {p.example !== null && p.default !== null && " · "}
                      {p.default !== null && (
                        <>
                          Default <code className="font-mono text-foreground/85">{p.default}</code>
                        </>
                      )}
                    </p>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </Part>
      )}

      {op.body && (
        <Part title="Request body">
          <div className="flex flex-col gap-1.5 rounded-lg border border-border/60 px-4 py-3">
            <p className="text-xs text-muted-foreground">
              JSON
              {op.body.schema && (
                <>
                  , <code className="font-mono text-foreground/85">{op.body.schema}</code>
                </>
              )}
              {op.body.required ? ", required" : ""}
            </p>
            {op.body.description && <Markdown text={op.body.description} className={PROSE} />}
          </div>
        </Part>
      )}

      <Part title="Responses">
        {op.responses.length > 0 && <Responses responses={op.responses} />}
        {op.sharesCommon && (
          <p className="text-xs text-muted-foreground">
            And the{" "}
            <a href="#errors" className="text-nebula-soft hover:underline">
              errors every route can give
            </a>
            .
          </p>
        )}
      </Part>
    </article>
  );
}

/** Responses by status, each with what it means and the schema of its body. */
function Responses({ responses }: { responses: Response[] }) {
  return (
    <dl className="flex flex-col divide-y divide-border/60 rounded-lg border border-border/60">
      {responses.map((r) => (
        <div key={r.status} className="flex gap-3 px-4 py-3">
          <dt className="w-10 shrink-0 font-mono text-[13px] font-medium text-foreground">
            {r.status}
          </dt>
          <dd className="flex min-w-0 flex-col gap-1">
            {r.description && <Markdown text={r.description} className={PROSE} />}
            {r.schema && (
              <p className="font-mono text-xs break-all text-muted-foreground">{r.schema}</p>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
        {title}
      </h4>
      {children}
    </div>
  );
}

function ReferenceUnreachable() {
  const router = useRouter();
  return (
    <main className="gutter mx-auto flex max-w-3xl flex-col gap-6 pt-[calc(var(--header-height)+3rem)] pb-24">
      <h1 className="font-display text-3xl font-black uppercase font-stretch-125%">
        API reference
      </h1>
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle>The reference couldn't be read from the API</AlertTitle>
        <AlertDescription>
          <p>It may be restarting. Try again in a moment.</p>
          <Button variant="outline" size="sm" onClick={() => router.invalidate()}>
            <RotateCwIcon data-icon="inline-start" />
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    </main>
  );
}
