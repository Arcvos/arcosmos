import { useId } from "react";
import { Field, Input } from "#/components/ui/input";

export interface ClassText {
  name: string;
  section: string;
}

export const NO_CLASS: ClassText = { name: "", section: "" };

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
