import { Link } from "@tanstack/react-router";
import { CHIP } from "#/components/ui/looks";

/** The app routes that take a `q` query. */
export type AppRoute =
  | "/apps/lookup"
  | "/apps/system"
  | "/apps/neighborhood"
  | "/apps/milky-way"
  | "/apps/hr"
  | "/apps/habitable-zone";

/** An example query, and what it shows (as the link's title). */
export interface Example {
  query: string;
  shows: string;
}

/** Example queries as links. */
export function Examples({
  to,
  examples,
  className,
}: {
  to: AppRoute;
  examples: Example[];
  className?: string;
}) {
  return (
    <ul className={className ?? "flex flex-wrap gap-2"}>
      {examples.map((example) => (
        <li key={example.query}>
          <Link to={to} search={{ q: example.query }} title={example.shows} className={CHIP}>
            {example.query}
          </Link>
        </li>
      ))}
    </ul>
  );
}
