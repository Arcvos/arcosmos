import { Link } from "@tanstack/react-router";

/** The app routes that take a `q` query. */
export type AppRoute =
  | "/apps/lookup"
  | "/apps/system"
  | "/apps/neighborhood"
  | "/apps/gaia"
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
    <ul className={className ?? "flex flex-wrap justify-center gap-2"}>
      {examples.map((example) => (
        <li key={example.query}>
          <Link
            to={to}
            search={{ q: example.query }}
            title={example.shows}
            className="inline-flex h-7 items-center rounded-full border border-border bg-background/40 px-3 text-[13px] text-foreground/80 transition-colors hover:border-nebula/60 hover:bg-secondary hover:text-foreground"
          >
            {example.query}
          </Link>
        </li>
      ))}
    </ul>
  );
}
