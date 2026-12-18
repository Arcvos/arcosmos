import { Link } from "@tanstack/react-router";
import { OrbitIcon, SearchXIcon, SplitIcon, TelescopeIcon } from "lucide-react";
import type { Candidate, Suggestion } from "api/rpc";
import { cn } from "cn";
import { Card } from "#/components/ui/card";
import type { ObjectError } from "./lookup/types";
import { ApiCallsSheet, type ApiCall } from "./ApiCallsSheet";
import { formatConfidence, nameMatchLabel } from "./format";
import { Problem } from "./PageCards";
import { ObjectLink, TypeBadge } from "./parts";
import { Examples, type AppRoute, type Example } from "./SearchForm";
import { GroupLabel } from "./viewport/overlay";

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
  const lookup = (
    <Link
      to="/apps/lookup"
      search={{ q: query }}
      className="font-semibold text-nebula-soft underline-offset-3 hover:underline"
    >
      Open it in the object lookup
    </Link>
  );
  return (
    <div className="flex flex-col items-start gap-6">
      {error.code === "ambiguous_identifier" ? (
        <Candidates message={error.message} candidates={error.details.candidates} to={to} />
      ) : error.code === "not_found" ? (
        <>
          <Problem icon={SearchXIcon} title={<>No object is known by “{query}”</>}>
            <p>
              Names are matched ignoring case, spacing, punctuation and common spelling variants.
              Designations need their catalog prefix, such as <code>HD 10700</code>,{" "}
              <code>HIP 8102</code> or <code>Gaia DR3 …</code>.
            </p>
          </Problem>
          {error.details?.suggestions && error.details.suggestions.length > 0 && (
            <Suggestions suggestions={error.details.suggestions} to={to} />
          )}
          <Tries label="Or try one of these" to={to} examples={examples} />
        </>
      ) : error.code === "not_a_system" ? (
        <>
          <Problem icon={OrbitIcon} title={<>“{query}” isn't a star system</>}>
            <p>{error.message}</p>
            {lookup}
          </Problem>
          <Tries label="Or try one of these systems" to={to} examples={examples} />
        </>
      ) : error.code === "outside_coverage" ? (
        <>
          <Problem icon={TelescopeIcon} title={<>“{query}” is beyond the nearby-stars catalog</>}>
            <p>{error.message}</p>
            <p>
              The map draws stars from CNS5 and the Gaia Catalogue of Nearby Stars, which reach
              about 100 pc (326 light-years) from the Sun. A planet is drawn around the star it
              orbits.
            </p>
            {lookup}
          </Problem>
          <Tries label="Or try one of these" to={to} examples={examples} />
        </>
      ) : error.code === "invalid_request" ? (
        <Problem tone="error" title="That query can't be looked up">
          <p>{error.details.issues.map((issue) => issue.message).join(" ")}</p>
        </Problem>
      ) : (
        <Problem tone="error" title="The API couldn't answer">
          <p>{error.message}</p>
        </Problem>
      )}
      <ApiCallsSheet origin={origin} calls={calls} />
    </div>
  );
}

/** Queries that do have something to show. */
function Tries({ label, to, examples }: { label: string; to: AppRoute; examples: Example[] }) {
  return (
    <div className="flex flex-col gap-2">
      <GroupLabel>{label}</GroupLabel>
      <Examples to={to} examples={examples} />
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
    <div className={cn("flex flex-col gap-2", className)}>
      <GroupLabel>Did you mean</GroupLabel>
      <ul className="flex flex-wrap gap-2">
        {suggestions.map((s) => (
          <li key={s.id}>
            <Card size="sm" className="flex-row items-baseline gap-2 px-3 py-2">
              <ObjectLink object={s} to={to} />
              {s.name !== s.canonical_name && (
                <span className="text-[13px] text-muted-foreground">as {s.name}</span>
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
    <div className="flex w-full flex-col gap-4">
      <Problem icon={SplitIcon} title="Which one did you mean?">
        <p>{message} The API answers 300 and lists them, rather than guess.</p>
      </Problem>
      <ul className="grid gap-3 sm:grid-cols-2">
        {candidates.map((c) => (
          <li key={c.id} className="flex">
            <Card size="sm" className="w-full gap-2 px-4 transition-colors hover:ring-nebula/50">
              <div className="flex items-start justify-between gap-2">
                <ObjectLink object={c} to={to} className="text-base" />
                <TypeBadge type={c.object_type} />
              </div>
              <p className="text-[13px] text-muted-foreground">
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
