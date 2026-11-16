import {
  createFileRoute,
  useRouter,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import {
  BookMarkedIcon,
  CircleAlertIcon,
  LayersIcon,
  RotateCwIcon,
  SearchXIcon,
  SplitIcon,
} from "lucide-react";
import type { Candidate } from "api/rpc";
import { cn } from "cn";
import { ApiCallsSheet, pathSegment } from "#/components/apps/ApiCallsSheet";
import { ObjectView } from "#/components/apps/lookup/ObjectView";
import { Examples, SearchForm } from "#/components/apps/lookup/SearchForm";
import { formatConfidence, nameMatchLabel } from "#/components/apps/lookup/format";
import { ObjectLink, TypeBadge } from "#/components/apps/lookup/parts";
import type { Lookup, ObjectError } from "#/components/apps/lookup/types";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { lookupObject } from "#/server/objects";

interface LookupSearch {
  q?: string;
}

export const Route = createFileRoute("/apps/lookup")({
  validateSearch: (search: Record<string, unknown>): LookupSearch => {
    // The router parses search values as JSON, so ?q=31 arrives as a number.
    const raw = search.q;
    const q = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
    return q ? { q } : {};
  },
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ deps }) => (deps.q ? lookupObject({ data: deps.q }) : null),
  head: ({ loaderData }) => {
    const body = loaderData?.object;
    const name = body && "data" in body ? body.data.canonical_name : null;
    return {
      meta: [
        { title: name ? `${name} | Object lookup | Arcosmos` : "Object lookup | Arcosmos" },
        {
          name: "description",
          content: name
            ? `${name} in Arcosmos: every identifier, measurement and classification the hosted catalogs publish for it, each traced to its source.`
            : "Look up any star, exoplanet or galaxy by name or catalog designation, and see what SIMBAD, the NASA Exoplanet Archive and the nearby-star catalogs each say about it.",
        },
      ],
    };
  },
  component: LookupPage,
  errorComponent: LookupError,
});

function LookupPage() {
  const { q } = Route.useSearch();
  const result = Route.useLoaderData();
  // True while a new query loads; the previous result stays up, dimmed, until it arrives.
  const pending = useRouterState({ select: (s) => s.status === "pending" });

  return (
    <LookupLayout query={q} pending={pending}>
      <div className={cn("transition-opacity", pending && "pointer-events-none opacity-50")}>
        {q && result ? <Result query={q} result={result} /> : <Intro />}
      </div>
    </LookupLayout>
  );
}

function LookupLayout({
  query,
  pending,
  children,
}: {
  query: string | undefined;
  pending: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />

      <section
        className={cn(
          "gutter mx-auto flex max-w-4xl flex-col items-center gap-5 text-center",
          query ? "pt-10 pb-10" : "pt-[clamp(3rem,10svh,6rem)] pb-12",
        )}
      >
        <h1
          className={cn(
            "font-display leading-[0.95] font-black text-balance font-stretch-125% uppercase",
            query ? "text-[clamp(1.5rem,3vw,2.25rem)]" : "text-[clamp(2rem,5vw,3.75rem)]",
          )}
        >
          Object Lookup
        </h1>
        {!query && (
          <p className="max-w-[58ch] text-lg leading-relaxed text-foreground/85">
            Type any name or catalog designation. Arcosmos resolves it to one object, then shows
            what SIMBAD, the NASA Exoplanet Archive and the nearby-star catalogs each publish about
            it.
          </p>
        )}
        <SearchForm query={query} pending={pending} />
        {!query && <Examples />}
      </section>

      <section aria-live="polite" className="gutter mx-auto max-w-6xl">
        {children}
      </section>
    </main>
  );
}

const FEATURES = [
  {
    icon: SplitIcon,
    title: "Any name, one object",
    text: "Common names, Bayer letters, HD, HIP, 2MASS and Gaia designations, and their spelling variants all resolve to the same object.",
  },
  {
    icon: LayersIcon,
    title: "Every catalog side by side",
    text: "Each catalog's value is shown as published, with its own uncertainty. Nothing is averaged, rounded or converted.",
  },
  {
    icon: BookMarkedIcon,
    title: "Traced to the source",
    text: "Every value names its catalog, release and paper, and each catalog comes with its license and citation.",
  },
];

function Intro() {
  return (
    <ul className="mx-auto grid max-w-5xl gap-4 md:grid-cols-3">
      {FEATURES.map(({ icon: Icon, title, text }) => (
        <li key={title} className="flex">
          <Card className="w-full gap-3 px-5 py-5">
            <span className="flex size-9 items-center justify-center rounded-md border border-border bg-secondary/60 text-nebula-soft">
              <Icon className="size-4.5" />
            </span>
            <h2 className="text-base font-medium">{title}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
          </Card>
        </li>
      ))}
    </ul>
  );
}

function Result({ query, result }: { query: string; result: Lookup }) {
  const { origin, object, related } = result;
  if ("error" in object) return <Problem query={query} origin={origin} body={object} />;
  if (!related) return null;
  return <ObjectView query={query} origin={origin} body={object} related={related} />;
}

/** A query that didn't resolve to one object: several candidates, none, or a bad query. */
function Problem({ query, origin, body }: { query: string; origin: string; body: ObjectError }) {
  const error = body.error;
  const calls = [{ label: "Object", path: `/objects/${pathSegment(query)}`, body }];

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      {error.code === "ambiguous_identifier" ? (
        <Candidates message={error.message} candidates={error.details.candidates} />
      ) : error.code === "not_found" ? (
        <>
          <Alert>
            <SearchXIcon />
            <AlertTitle>No object is known by “{query}”</AlertTitle>
            <AlertDescription>
              Names are matched ignoring case, spacing and common spelling variants. Designations
              need their catalog prefix, such as <code>HD 10700</code>, <code>HIP 8102</code> or{" "}
              <code>Gaia DR3 …</code>.
            </AlertDescription>
          </Alert>
          <div className="flex flex-col items-center gap-3">
            <p className="text-sm text-muted-foreground">Or try one of these:</p>
            <Examples />
          </div>
        </>
      ) : error.code === "invalid_request" ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>That query can't be looked up</AlertTitle>
          <AlertDescription>
            {error.details.issues.map((issue) => issue.message).join(" ")}
          </AlertDescription>
        </Alert>
      ) : (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>The API couldn't answer</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}
      <div className="flex justify-center">
        <ApiCallsSheet origin={origin} calls={calls} />
      </div>
    </div>
  );
}

function Candidates({ message, candidates }: { message: string; candidates: Candidate[] }) {
  return (
    <div className="flex flex-col gap-4">
      <Alert>
        <SplitIcon />
        <AlertTitle>Which one did you mean?</AlertTitle>
        <AlertDescription>
          {message} The API answers 300 and lists them, rather than guess.
        </AlertDescription>
      </Alert>
      <ul className="grid gap-3 sm:grid-cols-2">
        {candidates.map((c) => (
          <li key={c.id} className="flex">
            <Card size="sm" className="w-full gap-2 px-4 transition-colors hover:ring-nebula/50">
              <div className="flex items-start justify-between gap-2">
                <ObjectLink object={c} className="text-base" />
                <TypeBadge type={c.object_type} />
              </div>
              <p className="text-xs text-muted-foreground">
                Matched <span className="font-mono text-foreground/85">{c.matched_identifier}</span>
                , {nameMatchLabel(c.match)}. Confidence {formatConfidence(c.confidence)}.
              </p>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LookupError({ error }: ErrorComponentProps) {
  const { q } = Route.useSearch();
  const router = useRouter();
  console.error(error);

  return (
    <LookupLayout query={q} pending={false}>
      <Alert variant="destructive" className="mx-auto max-w-3xl">
        <CircleAlertIcon />
        <AlertTitle>The lookup couldn't reach the Arcosmos API</AlertTitle>
        <AlertDescription>
          <p>It may be restarting. Try again in a moment.</p>
          <Button variant="outline" size="sm" onClick={() => router.invalidate()}>
            <RotateCwIcon data-icon="inline-start" />
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    </LookupLayout>
  );
}
