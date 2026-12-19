import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRightIcon, LoaderCircleIcon, SearchIcon } from "lucide-react";
import { cn } from "cn";
import { NameCompletionBox } from "#/components/apps/NameCompletion";
import type { AppRoute } from "#/components/apps/SearchForm";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "#/components/ui/input-group";
import type { AppLabel } from "#/server/api";
import { SEARCH_BOX, SEARCH_SUBMIT } from "./surface";

/** Search values a new query keeps, such as the neighborhood's radius. */
export type KeptSearch = Record<string, string | boolean | undefined>;

/** The label each app's calls carry, for its search box's name completion. */
const APP_LABELS: Record<AppRoute, AppLabel> = {
  "/apps/lookup": "lookup",
  "/apps/system": "system",
  "/apps/neighborhood": "neighborhood",
  "/apps/milky-way": "milky-way",
  "/apps/hr": "hr",
  "/apps/habitable-zone": "habitable-zone",
};

/**
 * An app's search box. A plain GET form, so it works before the page hydrates; after that the
 * router navigates, or `onSearch` takes the query. A new query keeps the app's other search
 * values. Names complete as they are typed (NameCompletionBox); picking one searches for it.
 */
export function PanelSearch({
  to,
  q,
  kept = {},
  onSearch,
  pending,
  placeholder,
  label,
  submitLabel,
}: {
  to: AppRoute;
  q: string | undefined;
  kept?: KeptSearch;
  onSearch?: (query: string) => void;
  pending: boolean;
  placeholder: string;
  label: string;
  submitLabel: string;
}) {
  const navigate = useNavigate();
  const [value, setValue] = useState(q ?? "");
  // A new query, as from following a link, shows in the box.
  const [shown, setShown] = useState(q);
  if (shown !== q) {
    setShown(q);
    setValue(q ?? "");
  }

  function search(query: string) {
    if (onSearch) onSearch(query);
    else void navigate({ to, search: { ...kept, q: query } as { q: string } });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = new FormData(event.currentTarget).get("q");
    const query = typeof typed === "string" ? typed.trim() : "";
    if (query) search(query);
  }

  return (
    <form role="search" action={to} method="get" onSubmit={submit} className="min-w-0 flex-1">
      {Object.entries(kept).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={String(value)} />
      ))}
      <NameCompletionBox
        app={APP_LABELS[to]}
        value={value}
        onValueChange={setValue}
        onPick={(completion) => {
          setValue(completion.name);
          search(completion.query);
        }}
      >
        {(completion) => (
          <InputGroup className={SEARCH_BOX}>
            <InputGroupAddon>
              <SearchIcon className="size-4" />
            </InputGroupAddon>
            <InputGroupInput
              {...completion}
              name="q"
              placeholder={placeholder}
              aria-label={label}
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              required
            />
            <InputGroupAddon align="inline-end">
              <SubmitButton pending={pending} label={submitLabel} />
            </InputGroupAddon>
          </InputGroup>
        )}
      </NameCompletionBox>
    </form>
  );
}

/** A search's submit: an arrow, or a spinner while the result loads. */
export function SubmitButton({
  pending,
  label,
  className,
}: {
  pending: boolean;
  label: string;
  className?: string;
}) {
  return (
    <InputGroupButton
      type="submit"
      variant="ghost"
      size="icon-xs"
      disabled={pending}
      aria-label={label}
      title={label}
      className={cn(SEARCH_SUBMIT, className)}
    >
      {pending ? <LoaderCircleIcon className="animate-spin" /> : <ArrowRightIcon />}
    </InputGroupButton>
  );
}
