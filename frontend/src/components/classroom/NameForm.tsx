// What a student types to start a lab for a class that asks for names.
import { useId, useState } from "react";
import { ArrowRightIcon, LoaderCircleIcon } from "lucide-react";
import type { StudentName } from "#/components/labs/saved";
import { Button } from "#/components/ui/button";
import { FINE_PRINT } from "#/components/ui/facts";
import { Field, Input } from "#/components/ui/input";

/** As long as the API takes (api/src/classroom/schemas.ts). */
const NAME_MAX = 60;

const FIELDS = [
  { part: "first", label: "First name", autoComplete: "given-name" },
  { part: "last", label: "Last name", autoComplete: "family-name" },
] as const;

export function NameForm({
  autoFocus = false,
  busy,
  onStart,
  onCancel,
}: {
  /** For a form a button opened: on the page as it loads, the lab comes first. */
  autoFocus?: boolean;
  busy: boolean;
  onStart: (name: StudentName) => void;
  /** Back to the run this one would replace, where there is one. */
  onCancel?: () => void;
}) {
  const id = useId();
  const [name, setName] = useState<StudentName>({ first: "", last: "" });
  const typed = { first: name.first.trim(), last: name.last.trim() };
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        onStart(typed);
      }}
    >
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-3">
          {FIELDS.map(({ part, label, autoComplete }) => (
            <Field key={part} id={`${id}-${part}`} label={label}>
              <Input
                id={`${id}-${part}`}
                value={name[part]}
                maxLength={NAME_MAX}
                required
                // More than spaces.
                pattern=".*\S.*"
                autoFocus={autoFocus && part === "first"}
                autoComplete={autoComplete}
                aria-describedby={`${id}-why`}
                onChange={(event) => setName({ ...name, [part]: event.target.value })}
              />
            </Field>
          ))}
        </div>
        <p id={`${id}-why`} className={FINE_PRINT}>
          As it is on your class list, so you get credit.
        </p>
      </div>
      <div className="flex flex-col gap-2.5">
        <Button
          type="submit"
          variant="main"
          size="lg"
          className="w-full"
          // Not while a name is missing: pressed then, the browser goes to that field and says so.
          disabled={busy}
        >
          Start the lab
          {busy ? <LoaderCircleIcon className="animate-spin" /> : <ArrowRightIcon />}
        </Button>
        {onCancel && (
          <Button variant="quiet" size="lg" type="button" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
