import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  PlayIcon,
  RotateCwIcon,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { CopyButton } from "#/components/apps/CopyButton";
import {
  CONTENTS_HEADING,
  CONTENTS_LINK,
  CONTENTS_LIST,
  DocsSwitch,
} from "#/components/docs/Contents";
import { Markdown, inline } from "#/components/docs/Markdown";
import { curlOf } from "#/components/docs/curl";
import { CODE_TEXT, Highlighted } from "#/components/docs/highlight";
import { outline, slugOf, type Topic } from "#/components/docs/topics";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { pageHead, siteUrl } from "#/lib/site";
import { apiNode, breadcrumbs } from "#/lib/structured-data";
import { apiReference } from "#/server/docs";

/** Body text: descriptions of parameters, responses and the parts folded under a route. */
const PROSE = "flex flex-col gap-3 text-[0.9375rem] leading-7 text-foreground/70";
/** A route's first paragraph, which says what it does. */
const LEAD = "flex flex-col gap-3 text-base leading-7 text-foreground/85";
/** A small heading in the site's purple: a route's parts, the quick start's fields. */
const EYEBROW = "text-xs font-semibold tracking-[0.16em] text-nebula-soft uppercase";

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
      structuredData: [
        apiNode(),
        breadcrumbs([{ name: "API reference", url: siteUrl("/docs/api") }]),
      ],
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

/**
 * Parts of the introduction that continue the one before them: the versioning policy's
 * "What may change within v1" and the like. They're shown under it, and the contents list
 * only the part they continue.
 */
const CONTINUES = /^What\b/;

type OverviewSection = { id: string; title: string; text: string; parts: Topic[] };

/** The API's introduction as the page shows it: its lead, then a section per titled part. */
function overviewOf(introduction: string) {
  const { lead, more, topics } = outline(introduction);
  const sections: OverviewSection[] = [];
  for (const topic of topics) {
    const last = sections.at(-1);
    if (last && CONTINUES.test(topic.title)) {
      last.parts.push(topic);
    } else {
      // Prefixed, so "API keys" doesn't take the anchor of the routes of that name.
      const id = `overview-${slugOf(topic.title)}`;
      sections.push({ id, title: topic.title, text: topic.text, parts: [] });
    }
  }
  return { lead: [lead, more].filter(Boolean).join("\n\n"), sections };
}

type Overview = ReturnType<typeof overviewOf>;

/** The contents beside the page: the overview's sections, then the routes by tag. */
function contentsOf(reference: Reference, overview: Overview) {
  return [
    {
      id: "introduction",
      title: "Overview",
      entries: [
        { id: "introduction", label: "Introduction" },
        ...overview.sections.map((s) => ({ id: s.id, label: s.title })),
        ...(reference.common.length > 0 ? [{ id: "errors", label: "Errors" }] : []),
      ],
    },
    ...reference.groups.map((group) => ({
      id: tagSlug(group.name),
      title: group.name,
      entries: group.operations.map((op) => ({ id: op.id, label: op.summary })),
    })),
  ];
}

type Contents = ReturnType<typeof contentsOf>;

function ReferencePage() {
  const reference = Route.useLoaderData();
  const overview = useMemo(() => overviewOf(reference.introduction), [reference]);
  const contents = useMemo(() => contentsOf(reference, overview), [reference, overview]);
  const commonStatuses = reference.common.map((r) => r.status);
  return (
    <main className="pt-(--header-height) pb-32">
      <div className="gutter mx-auto grid max-w-7xl gap-16 pt-[clamp(2rem,6svh,4rem)] lg:grid-cols-[15rem_minmax(0,1fr)] xl:gap-20">
        <ContentsNav contents={contents} />
        <div className="flex min-w-0 max-w-[50rem] flex-col gap-28">
          <Introduction reference={reference} overview={overview} />
          {reference.groups.map((group) => (
            <section
              key={group.name}
              id={tagSlug(group.name)}
              aria-labelledby={`${tagSlug(group.name)}-title`}
              className="flex scroll-mt-24 flex-col gap-16"
            >
              <header className="flex flex-col gap-3 border-t-2 border-nebula/60 pt-10">
                <h2
                  id={`${tagSlug(group.name)}-title`}
                  className="font-display text-[clamp(1.6rem,3vw,2.25rem)] leading-none font-black tracking-wide uppercase font-stretch-125%"
                >
                  {group.name}
                </h2>
                {group.description && (
                  <Markdown
                    text={group.description}
                    className="text-lg leading-relaxed text-foreground/70"
                  />
                )}
              </header>
              {group.operations.map((op) => (
                <OperationEntry key={op.id} op={op} commonStatuses={commonStatuses} />
              ))}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}

/**
 * The section being read: the last whose top has passed a line just under the header. The
 * line sits below where a link in the contents scrolls its target to (`scroll-mt-24`), so
 * the entry clicked is the one marked.
 */
function useReading(ids: string[]) {
  const [reading, setReading] = useState<string | null>(null);
  useEffect(() => {
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => element !== null);
    let frame = 0;
    const update = () => {
      frame = 0;
      let current: string | null = null;
      for (const element of elements) {
        if (element.getBoundingClientRect().top > 130) break;
        current = element.id;
      }
      // At the foot of the page the last section is being read, however short it is.
      const end = document.documentElement.scrollHeight - 2;
      if (window.scrollY + window.innerHeight >= end) current = elements.at(-1)?.id ?? current;
      setReading(current);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [ids]);
  return reading;
}

/** The contents, beside the reference on a wide screen, the section being read marked. */
function ContentsNav({ contents }: { contents: Contents }) {
  // Every anchor in the page's order: a group's own, then its entries'.
  const ids = useMemo(
    () => [...new Set(contents.flatMap((group) => [group.id, ...group.entries.map((e) => e.id)]))],
    [contents],
  );
  const reading = useReading(ids);
  const scroller = useRef<HTMLDivElement>(null);

  // Keep the marked entry in view as the page scrolls past more entries than fit.
  useEffect(() => {
    const box = scroller.current;
    const link = box?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!box || !link) return;
    const margin = 48;
    if (
      link.offsetTop < box.scrollTop + margin ||
      link.offsetTop + link.offsetHeight > box.scrollTop + box.clientHeight - margin
    ) {
      box.scrollTo({ top: link.offsetTop - box.clientHeight / 3, behavior: "smooth" });
    }
  }, [reading]);

  return (
    <nav aria-label="API reference" className="hidden lg:block">
      <div
        ref={scroller}
        className="sticky top-[calc(var(--header-height)+1.5rem)] flex max-h-[calc(100svh-var(--header-height)-3rem)] flex-col gap-9 overflow-y-auto pr-3 pb-8 text-sm scrollbar-thin"
      >
        <DocsSwitch current="reference" />
        {contents.map((group) => (
          <div key={group.title} className="flex flex-col gap-3">
            <a href={`#${group.id}`} className={CONTENTS_HEADING}>
              {group.title}
            </a>
            <ul className={CONTENTS_LIST}>
              {group.entries.map((entry) => {
                const current = entry.id === reading;
                return (
                  <li key={entry.id}>
                    <a
                      href={`#${entry.id}`}
                      aria-current={current ? "location" : undefined}
                      data-current={current ? "" : undefined}
                      className={CONTENTS_LINK}
                    >
                      {entry.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

function Introduction({ reference, overview }: { reference: Reference; overview: Overview }) {
  const curl = curlOf(new URL(reference.server).origin, "/objects/Betelgeuse");
  return (
    <div className="flex flex-col gap-14">
      <header id="introduction" className="flex scroll-mt-24 flex-col gap-7">
        <div className="flex flex-col gap-4">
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
        {overview.lead && (
          <Markdown
            text={overview.lead}
            className="flex max-w-[62ch] flex-col gap-3 text-lg leading-relaxed text-foreground/85"
          />
        )}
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
        <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-col gap-2 px-5 py-4">
            <p className={EYEBROW}>Base URL</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 font-mono text-sm break-all text-foreground/90">
                {reference.server}
              </code>
              <CopyButton text={reference.server} label="Copy the base URL" />
            </div>
          </div>
          <div className="flex flex-col gap-2 px-5 py-4">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className={EYEBROW}>A first request</span>
              <span className="text-xs text-muted-foreground">
                with your key in <code className="font-mono">ARCOSMOS_API_KEY</code>
              </span>
            </p>
            <div className="flex items-start gap-2">
              <code className={`flex-1 font-mono text-[13px] leading-6 break-all ${CODE_TEXT}`}>
                <Highlighted code={curl} lang="bash" />
              </code>
              <CopyButton text={curl} label="Copy as curl" />
            </div>
          </div>
        </div>
      </header>

      <div className="flex flex-col">
        {overview.sections.map((section) => (
          <OverviewRow key={section.id} id={section.id} title={section.title}>
            <Markdown text={section.text} className={PROSE} />
            {section.parts.map((part) => (
              <div key={part.title} className="flex flex-col gap-2 pt-2">
                <h3 className="text-[0.9375rem] font-semibold text-foreground">
                  {inline(part.title)}
                </h3>
                <Markdown text={part.text} className={PROSE} />
              </div>
            ))}
          </OverviewRow>
        ))}
        {reference.common.length > 0 && (
          <OverviewRow id="errors" title="Errors">
            <p className="text-[0.9375rem] leading-7 text-foreground/70">
              An error is{" "}
              <code className="rounded bg-nebula/10 px-1 py-px font-mono text-[0.85em] text-nebula-soft">
                {"{ error: { code, message, details? } }"}
              </code>
              , and each code declares its exact details. Every route can give these; each route
              lists its others.
            </p>
            <Responses responses={reference.common} />
          </OverviewRow>
        )}
      </div>
    </div>
  );
}

/** A part of the overview: its title in the margin, its text beside it. */
function OverviewRow({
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
      aria-labelledby={`${id}-title`}
      className="grid scroll-mt-24 gap-x-10 gap-y-3 border-t border-border/60 py-8 md:grid-cols-[10rem_minmax(0,1fr)]"
    >
      <h2 id={`${id}-title`} className="text-base leading-7 font-semibold text-nebula-soft">
        <a href={`#${id}`} className="transition-colors hover:text-foreground">
          {inline(title)}
        </a>
      </h2>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </section>
  );
}

/**
 * One route: its title and address, what it does in a paragraph, the rest of its
 * description folded by topic, then its parameters, body and responses.
 */
function OperationEntry({ op, commonStatuses }: { op: Operation; commonStatuses: string[] }) {
  const { lead, more, topics } = outline(op.description);
  const details = more ? [{ title: "About this route", text: more }, ...topics] : topics;
  return (
    <article
      id={op.id}
      aria-labelledby={`${op.id}-title`}
      className="flex scroll-mt-24 flex-col gap-10 border-t border-border/60 pt-12"
    >
      <header className="flex flex-col gap-5">
        <h3 id={`${op.id}-title`} className="text-2xl font-semibold tracking-tight text-balance">
          <a href={`#${op.id}`} className="transition-colors hover:text-nebula-soft">
            {op.summary}
          </a>
        </h3>
        <Endpoint op={op} />
        {lead && <Markdown text={lead} className={LEAD} />}
      </header>

      {details.length > 0 && (
        <Part title="Details">
          <Disclosures topics={details} />
        </Part>
      )}

      {op.parameters.length > 0 && (
        <Part title="Parameters">
          <ul className="flex flex-col divide-y divide-border/60 border-y border-border/60">
            {op.parameters.map((p) => (
              <li key={`${p.in}:${p.name}`} className="flex flex-col gap-2 py-4">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <code className="font-mono text-[0.9375rem] font-semibold text-foreground">
                    {p.name}
                  </code>
                  <span className="font-mono text-xs text-muted-foreground">{p.type}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.in === "path" ? "path" : "query"}
                  </span>
                  {p.required && <span className="text-xs font-medium text-warm">required</span>}
                </div>
                {p.description && <Markdown text={p.description} className={PROSE} />}
                {(p.example !== null || p.default !== null) && (
                  <p className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
                    {p.example !== null && (
                      <span>
                        Example <code className="font-mono text-foreground/85">{p.example}</code>
                      </span>
                    )}
                    {p.default !== null && (
                      <span>
                        Default <code className="font-mono text-foreground/85">{p.default}</code>
                      </span>
                    )}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {op.body && (
        <Part title="Request body">
          <div className="flex flex-col gap-2">
            <p className="text-[13px] text-muted-foreground">
              JSON
              {op.body.schema && (
                <>
                  , <code className="font-mono text-foreground/85">{op.body.schema}</code>
                </>
              )}
              {op.body.required && <span className="font-medium text-warm">, required</span>}
            </p>
            {op.body.description && <Markdown text={op.body.description} className={PROSE} />}
          </div>
        </Part>
      )}

      <Part title="Responses">
        {op.responses.length > 0 && <Responses responses={op.responses} />}
        {op.sharesCommon && (
          <p className="text-[13px] text-muted-foreground">
            Plus{" "}
            <a href="#errors" className="text-nebula-soft underline-offset-3 hover:underline">
              the errors every route can give
            </a>
            : {commonStatuses.join(", ")}.
          </p>
        )}
      </Part>
    </article>
  );
}

const METHOD_TONES: Record<string, string> = {
  GET: "bg-nebula/20 text-nebula-soft",
  POST: "bg-cool/15 text-cool",
  DELETE: "bg-destructive/15 text-destructive",
};

/** A route's method and address, with its path parameters marked, and a link to try it. */
function Endpoint({ op }: { op: Operation }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card py-2 pr-2 pl-2.5">
      <span
        className={`w-14 shrink-0 rounded-md py-0.5 text-center font-mono text-[11px] leading-5 font-semibold tracking-wide ${METHOD_TONES[op.method] ?? "bg-muted text-foreground"}`}
      >
        {op.method}
      </span>
      {/* On a narrow screen the path wraps only before a slash, never inside a word. */}
      <code className="min-w-0 flex-1 font-mono text-sm wrap-break-word text-foreground/90">
        <span className="text-muted-foreground">/api/v1</span>
        {op.path.split(/(?=\/)/).map((segment, i) => (
          <Fragment key={i}>
            <wbr />
            {segment.split(/(\{[^}]+\})/).map((part, j) =>
              part.startsWith("{") ? (
                <span key={j} className="text-nebula-soft">
                  {part}
                </span>
              ) : (
                part
              ),
            )}
          </Fragment>
        ))}
      </code>
      <a
        href={interactiveHref(op)}
        className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-nebula-soft transition-colors hover:bg-nebula/15 hover:text-foreground"
      >
        <PlayIcon className="size-3" />
        Try it
      </a>
    </div>
  );
}

/** The rest of a route's description, each part closed under its title. */
function Disclosures({ topics }: { topics: Topic[] }) {
  return (
    <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
      {topics.map((topic) => (
        <details key={topic.title} className="group">
          <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-[0.9375rem] font-medium text-foreground/90 transition-colors select-none hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
            <ChevronRightIcon className="size-4 shrink-0 text-nebula-soft transition-transform group-open:rotate-90" />
            {inline(topic.title)}
          </summary>
          <Markdown text={topic.text} className={`${PROSE} pr-5 pb-5 pl-11`} />
        </details>
      ))}
    </div>
  );
}

function statusTone(status: string) {
  if (status.startsWith("2")) return "bg-nebula/15 text-nebula-soft";
  if (status.startsWith("3")) return "bg-cool/10 text-cool";
  if (status.startsWith("4")) return "bg-warm/10 text-warm";
  if (status.startsWith("5")) return "bg-destructive/10 text-destructive";
  return "bg-muted text-foreground";
}

/** Responses by status, each with what it means and the schema of its body. */
function Responses({ responses }: { responses: Response[] }) {
  return (
    <ul className="flex flex-col divide-y divide-border/60 border-y border-border/60">
      {responses.map((r) => (
        <li key={r.status} className="flex items-start gap-4 py-3.5">
          <span
            className={`mt-1 w-12 shrink-0 rounded-md py-0.5 text-center font-mono text-xs font-semibold ${statusTone(r.status)}`}
          >
            {r.status}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            {r.description && <Markdown text={r.description} className={PROSE} />}
            {r.schema && (
              <p className="font-mono text-xs break-all text-muted-foreground">{r.schema}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <h4 className={EYEBROW}>{title}</h4>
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
