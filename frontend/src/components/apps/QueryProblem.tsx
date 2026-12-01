import { Link } from "@tanstack/react-router";
import { CircleAlertIcon, OrbitIcon, SearchXIcon, SplitIcon, TelescopeIcon } from "lucide-react";
import type { Candidate, Suggestion } from "api/rpc";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Card } from "#/components/ui/card";
import type { ObjectError } from "./lookup/types";
import { ApiCallsSheet, type ApiCall } from "./ApiCallsSheet";
import { formatConfidence, nameMatchLabel } from "./format";
import { ObjectLink, TypeBadge } from "./parts";
import { Examples, type AppRoute, type Example } from "./SearchForm";

/** The errors an app's first call can return: any object route's, and /system's and /nearby's own. */
export type QueryError =
  | ObjectError["error"]
  | { code: "not_a_system"; message: string; details?: undefined }
  | { code: "outside_coverage"; message: string; details?: undefined };

/**
 * A query that didn't resolve to something the app can show: several candidates, none,
 * a bad query, or (for the system viewer) an object that isn't a star.
 */
export function QueryProblem({
  query,
  origin,
  error,
  calls,
  to,
  examples,
}: {
  query: string;
  origin: string;
  error: QueryError;
  calls: ApiCall[];
  to: AppRoute;
  examples: Example[];
}) {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      {error.code === "ambiguous_identifier" ? (
        <Candidates message={error.message} candidates={error.details.candidates} to={to} />
      ) : error.code === "not_found" ? (
        <>
          <Alert>
            <SearchXIcon />
            <AlertTitle>No object is known by “{query}”</AlertTitle>
            <AlertDescription>
              Names are matched ignoring case, spacing, punctuation and common spelling variants.
              Designations need their catalog prefix, such as <code>HD 10700</code>,{" "}
              <code>HIP 8102</code> or <code>Gaia DR3 …</code>.
            </AlertDescription>
          </Alert>
          {error.details?.suggestions && error.details.suggestions.length > 0 && (
            <Suggestions suggestions={error.details.suggestions} to={to} />
          )}
          <div className="flex flex-col items-center gap-3">
            <p className="text-sm text-muted-foreground">Or try one of these:</p>
            <Examples to={to} examples={examples} />
          </div>
        </>
      ) : error.code === "not_a_system" ? (
        <>
          <Alert>
            <OrbitIcon />
            <AlertTitle>“{query}” isn't a star system</AlertTitle>
            <AlertDescription>
              <p>{error.message}</p>
              <Link
                to="/apps/lookup"
                search={{ q: query }}
                className="font-medium text-nebula-soft underline-offset-3 hover:underline"
              >
                Open it in the object lookup
              </Link>
            </AlertDescription>
          </Alert>
          <div className="flex flex-col items-center gap-3">
            <p className="text-sm text-muted-foreground">Or try one of these systems:</p>
            <Examples to={to} examples={examples} />
          </div>
        </>
      ) : error.code === "outside_coverage" ? (
        <>
          <Alert>
            <TelescopeIcon />
            <AlertTitle>“{query}” is beyond the nearby-stars catalog</AlertTitle>
            <AlertDescription>
              <p>{error.message}</p>
              <p>
                The map draws stars from CNS5 and the Gaia Catalogue of Nearby Stars, which reach
                about 100 pc (326 light-years) from the Sun. A planet is drawn around the star it
                orbits.
              </p>
              <Link
                to="/apps/lookup"
                search={{ q: query }}
                className="font-medium text-nebula-soft underline-offset-3 hover:underline"
              >
                Open it in the object lookup
              </Link>
            </AlertDescription>
          </Alert>
          <div className="flex flex-col items-center gap-3">
            <p className="text-sm text-muted-foreground">Or try one of these:</p>
            <Examples to={to} examples={examples} />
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

/**
 * Names that look like a query nothing matched ("Betelguese"), most alike first. Each links
 * to its object; one found by a name other than its own says which.
 */
export function Suggestions({
  suggestions,
  to,
  className,
}: {
  suggestions: Suggestion[];
  to: AppRoute;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center gap-2 ${className ?? ""}`}>
      <p className="text-sm text-muted-foreground">Did you mean</p>
      <ul className="flex flex-wrap justify-center gap-2">
        {suggestions.map((s) => (
          <li key={s.id}>
            <Card size="sm" className="flex-row items-baseline gap-2 px-3 py-2">
              <ObjectLink object={s} to={to} />
              {s.name !== s.canonical_name && (
                <span className="text-xs text-muted-foreground">as {s.name}</span>
              )}
              <TypeBadge type={s.object_type} />
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Candidates({
  message,
  candidates,
  to,
}: {
  message: string;
  candidates: Candidate[];
  to: AppRoute;
}) {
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
                <ObjectLink object={c} to={to} className="text-base" />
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
