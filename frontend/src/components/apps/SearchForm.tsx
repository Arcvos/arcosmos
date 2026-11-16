import { Link, useNavigate } from "@tanstack/react-router";
import { LoaderCircleIcon, SearchIcon } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#/components/ui/input-group";

/** The app routes that take a `q` query. */
export type AppRoute = "/apps/lookup" | "/apps/system";

/** An example query, and what it shows (as the link's title). */
export interface Example {
  query: string;
  shows: string;
}

/**
 * An app's search box. It submits as a plain GET form, so it works before the page
 * hydrates; once it has, the router navigates instead.
 */
export function SearchForm({
  to,
  query,
  pending,
  placeholder,
  submitLabel,
}: {
  to: AppRoute;
  query: string | undefined;
  pending: boolean;
  placeholder: string;
  submitLabel: string;
}) {
  const navigate = useNavigate();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("q");
    const q = typeof value === "string" ? value.trim() : "";
    if (q) void navigate({ to, search: { q } });
  }

  return (
    <form role="search" action={to} method="get" onSubmit={submit} className="w-full max-w-2xl">
      <InputGroup className="h-13 rounded-xl bg-card/80 pr-1.5 backdrop-blur-sm has-[[data-slot=input-group-control]:focus-visible]:ring-nebula/30 dark:bg-card/80">
        <InputGroupAddon className="pl-4">
          <SearchIcon className="size-5" />
        </InputGroupAddon>
        <InputGroupInput
          // Remounted per query, so following a link shows the new query in the box.
          key={query}
          name="q"
          defaultValue={query}
          placeholder={placeholder}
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
            {submitLabel}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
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
