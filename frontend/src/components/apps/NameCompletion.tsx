// Name completion for an app's search box: as someone types, the names that complete it
// (GET /names), most studied first. The box stays a plain input in a GET form, so it works
// before the page hydrates; the list is an ARIA combobox popup over it. Arrow keys move
// through the names, Enter picks one (or submits what was typed when none is chosen), and
// Escape closes the list.
import { useEffect, useId, useRef, useState } from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { cn } from "cn";
import { usePortalContainer } from "#/components/ui/portal-container";
import type { AppLabel } from "#/server/api";
import { completable, completeNames, type NameCompletion } from "#/server/names";
import { objectTypeLabel } from "./format";

/** How long typing must pause before names are asked for, in ms. */
const DEBOUNCE_MS = 150;

/**
 * Names already fetched, by app and query, so backspacing asks for nothing again. A request
 * that failed isn't kept: typing the same again asks again.
 */
const cache = new Map<string, NameCompletion[]>();

/** The names completing `value`, fetched once typing pauses; the last answer stays until the next. */
function useCompletions(value: string, app: AppLabel, active: boolean) {
  const [completions, setCompletions] = useState<NameCompletion[]>([]);
  useEffect(() => {
    const q = value.trim();
    if (!active || !completable(q)) {
      setCompletions([]);
      return;
    }
    const key = `${app}\u0000${q.toLowerCase()}`;
    const known = cache.get(key);
    if (known) {
      setCompletions(known);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      void completeNames({ data: { q, app } })
        .catch(() => null)
        .then((found) => {
          if (found) cache.set(key, found);
          // Without an answer, the list closes: the one open is for what was typed before.
          if (!stale) setCompletions(found ?? []);
        });
    }, DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [value, app, active]);
  return completions;
}

/** What the input needs to take part: spread it on the search box's input. */
export interface CompletionInputProps {
  value: string;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus: () => void;
  onBlur: () => void;
  role: "combobox";
  "aria-autocomplete": "list";
  "aria-expanded": boolean;
  "aria-controls": string;
  "aria-activedescendant": string | undefined;
}

/**
 * A search box with name completion. `children` renders the box, spreading the input props
 * on its input; the list opens under the whole box. Picking a name calls `onPick` with it:
 * request the object by its `query`.
 */
export function NameCompletionBox({
  app,
  value,
  onValueChange,
  onPick,
  children,
}: {
  app: AppLabel;
  value: string;
  onValueChange: (value: string) => void;
  onPick: (completion: NameCompletion) => void;
  children: (input: CompletionInputProps) => React.ReactElement;
}) {
  const [focused, setFocused] = useState(false);
  // Closed by Escape or a pick, until the next keystroke.
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(-1);
  const completions = useCompletions(value, app, focused);
  const anchor = useRef<HTMLDivElement>(null);
  const container = usePortalContainer();
  const id = useId();
  const listId = `${id}-names`;
  const open = focused && !dismissed && completions.length > 0;

  // A new list starts with nothing chosen, so Enter submits what was typed.
  useEffect(() => setActive(-1), [completions]);

  function pick(completion: NameCompletion) {
    setDismissed(true);
    onPick(completion);
  }

  const input: CompletionInputProps = {
    value,
    onChange: (event) => {
      setDismissed(false);
      // The list is still the last text's until the new one's arrives, so nothing in it stays
      // chosen: Enter submits what's typed now.
      setActive(-1);
      onValueChange(event.target.value);
    },
    onKeyDown: (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (completions.length === 0) return;
        event.preventDefault();
        setDismissed(false);
        // -1 is the text as typed: down from the last name, or up from the first, returns to it.
        const last = completions.length - 1;
        setActive((i) =>
          event.key === "ArrowDown" ? (i >= last ? -1 : i + 1) : i <= -1 ? last : i - 1,
        );
      } else if (event.key === "Enter" && open && active >= 0 && active < completions.length) {
        event.preventDefault();
        pick(completions[active]);
      } else if (event.key === "Enter") {
        // What was typed is submitted, so the list is done with, whether or not the page moves.
        setDismissed(true);
      } else if (event.key === "Escape" && open) {
        event.preventDefault();
        event.stopPropagation();
        setDismissed(true);
      }
    },
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    role: "combobox",
    "aria-autocomplete": "list",
    "aria-expanded": open,
    "aria-controls": listId,
    "aria-activedescendant": open && active >= 0 ? `${listId}-${active}` : undefined,
  };

  return (
    <PopoverPrimitive.Root open={open}>
      <PopoverPrimitive.Anchor asChild>
        <div ref={anchor} className="min-w-0 flex-1">
          {children(input)}
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal container={container}>
        <PopoverPrimitive.Content
          side="bottom"
          align="start"
          sideOffset={4}
          // The input keeps the focus; the list only shows.
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            if (anchor.current?.contains(event.target as Node)) event.preventDefault();
          }}
          className="z-50 w-(--radix-popper-anchor-width) min-w-56 overflow-hidden rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
        >
          <ul id={listId} role="listbox" aria-label="Names" className="flex flex-col">
            {completions.map((c, i) => (
              <li
                key={c.object.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                // Keeps the input focused, so the pick lands before the list closes.
                onMouseDown={(event) => event.preventDefault()}
                // Not mouseenter, which also fires when the list opens under a resting pointer:
                // Enter would then pick a name nobody chose.
                onMouseMove={() => setActive(i)}
                onClick={() => pick(c)}
                className={cn(
                  "flex cursor-pointer items-baseline justify-between gap-3 rounded-md px-2.5 py-1.5 text-sm",
                  i === active && "bg-secondary text-foreground",
                )}
              >
                <span className="min-w-0 truncate">
                  <span className="text-foreground">{c.name}</span>
                  {c.name !== c.object.canonical_name && (
                    <span className="text-muted-foreground"> · {c.object.canonical_name}</span>
                  )}
                </span>
                <span className="shrink-0 text-2xs text-muted-foreground">
                  {objectTypeLabel(c.object.object_type)}
                </span>
              </li>
            ))}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
