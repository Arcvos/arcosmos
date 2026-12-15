import { useState } from "react";
import { SearchIcon } from "lucide-react";
import { NameCompletionBox } from "#/components/apps/NameCompletion";
import { SubmitButton } from "#/components/apps/viewport/ViewportPanel";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#/components/ui/input-group";
import type { AppLabel } from "#/server/api";

/**
 * A lab's search box, in its card: finds a planet or star on the instrument in place, as
 * an app's inspector does (a step may say "use the search box"). Names complete as they're
 * typed, with the instrument's app label; picking one searches for it.
 */
export function LabFind({
  q,
  app,
  onSearch,
  pending,
  placeholder,
  label,
  submitLabel,
}: {
  /** What is searched now, shown in the box. */
  q: string | undefined;
  app: AppLabel;
  onSearch: (query: string) => void;
  pending: boolean;
  placeholder: string;
  label: string;
  submitLabel: string;
}) {
  const [value, setValue] = useState(q ?? "");
  // A new query, as from a step's link, shows in the box.
  const [shown, setShown] = useState(q);
  if (shown !== q) {
    setShown(q);
    setValue(q ?? "");
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = value.trim();
    if (query) onSearch(query);
  }

  return (
    <form role="search" onSubmit={submit}>
      <NameCompletionBox
        app={app}
        value={value}
        onValueChange={setValue}
        onPick={(completion) => {
          setValue(completion.name);
          onSearch(completion.query);
        }}
      >
        {(completion) => (
          <InputGroup className="h-9 rounded-lg bg-card/70 pr-1 dark:bg-card/70">
            <InputGroupAddon className="pl-3">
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
              className="text-sm"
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
