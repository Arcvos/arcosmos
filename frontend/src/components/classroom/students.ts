// A class's students and how their work went, for a class that asks for names: the figures over
// the list, and the list as a spreadsheet, to match with the one a professor keeps grades in.
import type { Student } from "api/rpc";
import { textCell } from "#/lib/csv";
import { clockText, isLate } from "./format";
import { medianOf } from "./tally";

export const studentName = (of: Pick<Student, "first_name" | "last_name">) =>
  `${of.first_name} ${of.last_name}`;

/** How long a student took, from starting to the last answer, in seconds. Null until then. */
export function secondsOf({ started_at, finished_at }: Student) {
  return finished_at === null ? null : (Date.parse(finished_at) - Date.parse(started_at)) / 1000;
}

/** Half of those who finished took less. Null while nobody has. */
export function typicalSeconds(students: Student[]) {
  return medianOf(
    students.flatMap((student) => {
      const value = secondsOf(student);
      return value === null ? [] : [{ value, count: 1 }];
    }),
  );
}

const COLUMNS = [
  "Last name",
  "First name",
  "Started",
  "Finished",
  "Late",
  "Questions answered",
  "Questions",
  "Right first try",
  "Questions marked",
  "Minutes",
];

/** The students as CSV, a row each in the order given, with times by the clock in `timeZone`. */
export function studentsCsv(
  students: Student[],
  { questions, dueOn, timeZone }: { questions: number; dueOn: string | null; timeZone: string },
) {
  const rows = students.map((student) => {
    const { started_at, finished_at } = student;
    const seconds = secondsOf(student);
    return [
      textCell(student.last_name),
      textCell(student.first_name),
      clockText(started_at, timeZone),
      finished_at ? clockText(finished_at, timeZone) : "",
      isLate(finished_at, dueOn, timeZone) ? "yes" : "",
      student.answered,
      questions,
      student.right_first,
      student.marked,
      seconds === null ? "" : (seconds / 60).toFixed(1),
    ].join(",");
  });
  // The mark at the start is what has Excel read the file as UTF-8, and so "Zoë" as "Zoë".
  return `\ufeff${[COLUMNS.join(","), ...rows].join("\r\n")}\r\n`;
}

/** A file's name from what's in it: "census-astr-102-section-1". */
export const fileName = (...parts: (string | null)[]) =>
  parts
    .join(" ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
