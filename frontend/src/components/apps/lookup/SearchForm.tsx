import { Link, useNavigate } from "@tanstack/react-router";
import { LoaderCircleIcon, SearchIcon } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#/components/ui/input-group";

/** Queries that show what resolution handles: names, spellings, designations, planets. */
export const EXAMPLES: { query: string; shows: string }[] = [
  { query: "Proxima Centauri", shows: "A star four catalogs describe" },
  { query: "alpha Cen A", shows: "Another spelling of alf Cen A" },
  { query: "Gaia DR3 5853498713190525696", shows: "A Gaia source id" },
  { query: "TRAPPIST-1", shows: "A star with seven planets" },
  { query: "HD 209458 b", shows: "An exoplanet" },
  { query: "M31", shows: "A galaxy, by its Messier number" },
  { query: "Pleiades", shows: "A cluster with thousands of members" },
  { query: "Fomalhaut b", shows: "A name two objects share" },
];

/**
 * The lookup's search box. It submits as a plain GET form, so it works before the page
 * hydrates; once it has, the router navigates instead.
 */
export function SearchForm({ query, pending }: { query: string | undefined; pending: boolean }) {
  const navigate = useNavigate();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("q");
    const q = typeof value === "string" ? value.trim() : "";
    if (q) void navigate({ to: "/apps/lookup", search: { q } });
  }

  return (
    <form
      role="search"
      action="/apps/lookup"
      method="get"
      onSubmit={submit}
      className="w-full max-w-2xl"
    >
      <InputGroup className="h-13 rounded-xl bg-card/80 pr-1.5 backdrop-blur-sm has-[[data-slot=input-group-control]:focus-visible]:ring-nebula/30 dark:bg-card/80">
        <InputGroupAddon className="pl-4">
          <SearchIcon className="size-5" />
        </InputGroupAddon>
        <InputGroupInput
          // Remounted per query, so following a link shows the new query in the box.
          key={query}
          name="q"
          defaultValue={query}
          placeholder="A name, designation or Gaia source id"
          aria-label="Object name or identifier"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          required
          className="text-base md:text-base"
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            type="submit"
            variant="default"
            size="sm"
            disabled={pending}
            className="h-9 rounded-lg px-4"
          >
            {pending && <LoaderCircleIcon className="animate-spin" />}
            Look up
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}

/** The example queries as links. */
export function Examples({ className }: { className?: string }) {
  return (
    <ul className={className ?? "flex flex-wrap justify-center gap-2"}>
      {EXAMPLES.map((example) => (
        <li key={example.query}>
          <Link
            to="/apps/lookup"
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
