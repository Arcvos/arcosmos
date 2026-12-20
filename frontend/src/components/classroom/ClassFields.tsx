// A class as a form asks for it: what it's called, and whether its students type their names.
import { useId } from "react";
import { Switch } from "#/components/ui/controls";
import { Field, Input } from "#/components/ui/input";

export interface ClassText {
  name: string;
  section: string;
}

export const NO_CLASS: ClassText = { name: "", section: "" };

/** Said wherever a professor can ask for names, before they do. */
export const APPROVAL =
  "Some schools have to approve a tool before it holds student names, so check with yours first.";

/** Whether a new class asks its students for their names. A class there already has it in its menu. */
export function AskForNames({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Switch
      on={on}
      onChange={onChange}
      label="Ask for student names"
      note="Students type their name to start, so you see who finished and what each one answered. When this is off, answers are anonymous."
    >
      <p>{APPROVAL}</p>
    </Switch>
  );
}

/** A class as typed, ready to send: no spaces at its ends, and no section where it's blank. */
export const classInput = ({ name, section }: ClassText) => ({
  name: name.trim(),
  section: section.trim() || null,
});

/** What a class is called, and which course or section it is: what its students see. */
export function ClassFields({
  value,
  onChange,
  autoFocus = false,
}: {
  value: ClassText;
  onChange: (value: ClassText) => void;
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <>
      <Field id={`${id}-name`} label="Class name">
        <Input
          id={`${id}-name`}
          value={value.name}
          maxLength={80}
          required
          autoFocus={autoFocus}
          autoComplete="off"
          placeholder="Stars and Galaxies"
          onChange={(event) => onChange({ ...value, name: event.target.value })}
        />
      </Field>
      <Field id={`${id}-section`} label="Course or section (optional)">
        <Input
          id={`${id}-section`}
          value={value.section}
          maxLength={80}
          autoComplete="off"
          placeholder="ASTR 102, Section 1"
          onChange={(event) => onChange({ ...value, section: event.target.value })}
        />
      </Field>
    </>
  );
}
