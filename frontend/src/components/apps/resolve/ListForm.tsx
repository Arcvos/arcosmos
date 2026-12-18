import { LoaderCircleIcon } from "lucide-react";
import { cn } from "cn";
import { CHIP, MAIN, PLAIN_BUTTON, QUIET } from "#/components/apps/viewport/surface";
import { Textarea } from "#/components/ui/textarea";
import { MAX_LINES, parseList } from "./list";

const PLACEHOLDER = [
  "Proxima Centauri",
  "TRAPPIST-1 e",
  "HD 10700",
  "Gaia DR3 5853498713190525696",
  "M 31",
].join("\n");

/** A list to try, and what it shows (as the button's title). */
export interface ExampleList {
  label: string;
  shows: string;
  names: string[];
}

/** The list box: one name or designation per line. Ctrl+Enter (or ⌘+Enter) submits. */
export function ListForm({
  text,
  onTextChange,
  onSubmit,
  pending,
  compact,
}: {
  text: string;
  onTextChange: (text: string) => void;
  onSubmit: () => void;
  pending: boolean;
  compact: boolean;
}) {
  const lines = parseList(text);
  const count = lines.length;
  const tooMany = count > MAX_LINES;
  // A row pasted from a spreadsheet keeps its tabs, and a tab can't be part of a name.
  const tabbed = lines.filter((l) => l.query.includes("\t")).length;

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (count > 0 && !tooMany && !pending) onSubmit();
  }

  return (
    <form onSubmit={submit} className="flex w-full max-w-3xl flex-col gap-3 text-left">
      <label htmlFor="resolve-list" className="sr-only">
        Names and designations, one per line
      </label>
      <Textarea
        id="resolve-list"
        name="list"
        value={text}
        onChange={(event) => onTextChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder={PLACEHOLDER}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        aria-invalid={tooMany || undefined}
        aria-describedby="resolve-list-count"
        className={cn(
          "field-sizing-fixed resize-y rounded-xl bg-card px-4 py-3 font-mono text-sm leading-6 md:text-sm dark:bg-card",
          compact ? "h-36" : "h-60",
        )}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p
          id="resolve-list-count"
          className={cn("text-sm", tooMany ? "text-destructive" : "text-muted-foreground")}
        >
          {tooMany
            ? `${count.toLocaleString("en-US")} lines. The resolver takes up to ${MAX_LINES} at a time.`
            : count === 0
              ? "One name or designation per line."
              : `${count} ${count === 1 ? "line" : "lines"}, of up to ${MAX_LINES}`}
        </p>
        <div className="flex items-center gap-2">
          {text && (
            <button
              type="button"
              disabled={pending}
              onClick={() => onTextChange("")}
              className={cn(PLAIN_BUTTON, QUIET)}
            >
              Clear
            </button>
          )}
          <button
            type="submit"
            disabled={pending || count === 0 || tooMany}
            className={cn(PLAIN_BUTTON, MAIN)}
          >
            {pending && <LoaderCircleIcon className="animate-spin" />}
            Resolve
          </button>
        </div>
      </div>
      {tabbed > 0 && (
        <p className="text-sm text-warm">
          {tabbed === 1 ? "A line holds" : `${tabbed} lines hold`} tabs, as a row pasted from a
          spreadsheet does. Each line is sent whole, so paste a single column of names.
        </p>
      )}
    </form>
  );
}

/** Lists to try, as buttons that fill the box and resolve them. */
export function ExampleLists({
  examples,
  onPick,
  disabled,
}: {
  examples: ExampleList[];
  onPick: (example: ExampleList) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-2">
      <p className="text-sm text-muted-foreground">Or try a list:</p>
      <ul className="flex flex-wrap justify-center gap-2">
        {examples.map((example) => (
          <li key={example.label}>
            <button
              type="button"
              title={example.shows}
              disabled={disabled}
              onClick={() => onPick(example)}
              className={CHIP}
            >
              {example.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
