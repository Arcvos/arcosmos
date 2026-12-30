// How the classroom's pages word things: a class, a due date, a share. A due date is a calendar
// day, written the same on the server and in any browser. When a student finished is a moment,
// written in the professor's own time zone, which only their browser knows (Moment.tsx).

/** A class as one line: "Stars and Galaxies, ASTR 102 Section 1". */
export function classLine({ name, section }: { name: string; section: string | null }) {
  return section ? `${name}, ${section}` : name;
}

/** A calendar day, 2027-02-12, as "Friday, February 12", or short as "Fri, Feb 12". */
export function dayText(day: string, form: "long" | "short" = "long") {
  const date = new Date(`${day}T00:00:00Z`);
  return date.toLocaleDateString("en-US", {
    weekday: form,
    month: form,
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Today as a calendar day, in UTC. */
export const today = () => new Date().toISOString().slice(0, 10);

/** A number of things: "1 question", "6 questions". */
export function count(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** A share in whole percent: "41%". */
export const percent = (part: number, whole: number) =>
  `${whole > 0 ? Math.round((100 * part) / whole) : 0}%`;

/**
 * How long something took, in the unit that suits it: "40 s", "17 min", "5 hours", "3 days". A
 * lab left open overnight takes days. `long` writes the unit out, as a sentence does.
 */
export function timeText(seconds: number, form: "long" | "short" = "short") {
  if (seconds >= 40 * 3600) return count(Math.round(seconds / 86_400), "day");
  if (seconds >= 100 * 60) return count(Math.round(seconds / 3600), "hour");
  const [n, unit, short] =
    seconds < 59.5 ? [seconds, "second", "s"] : [seconds / 60, "minute", "min"];
  return form === "long" ? count(Math.round(n), unit) : `${Math.round(n)} ${short}`;
}

/** A moment as a clock in `timeZone` reads it, for a spreadsheet: "2027-02-11 21:42". */
export function clockText(iso: string, timeZone: string) {
  // Swedish writes a date as ISO 8601 does.
  return new Date(iso).toLocaleString("sv-SE", { timeZone }).slice(0, 16);
}

/** The same for a reader: "Thursday, February 11 at 9:42 PM", or short "Thu, Feb 11, 9:42 PM". */
export function momentText(iso: string, timeZone: string, form: "long" | "short" = "long") {
  const day = dayText(clockText(iso, timeZone).slice(0, 10), form);
  const time = new Date(iso)
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone })
    // The narrow space some versions of the browser's data put before AM and PM.
    .replace("\u202f", " ");
  return form === "long" ? `${day} at ${time}` : `${day}, ${time}`;
}

/** Whether a moment is past the end of a due date, by a clock in `timeZone`. */
export function isLate(iso: string | null, dueOn: string | null, timeZone: string) {
  return iso !== null && dueOn !== null && clockText(iso, timeZone).slice(0, 10) > dueOn;
}

/** A number with its unit, as a sentence writes it: "52%", "150 in 1,000". */
export function withUnit(value: string, unit: string) {
  return unit === "%" ? `${value}%` : `${value} ${unit}`.trim();
}

/** What a professor is told of letting students finish an assignment later, wherever they can. */
export const FINISH_LATER = {
  label: "Let students finish later",
  does: "A student's work stays in their browser for 30 days, so they can close the lab and carry on from where they were.",
  note: "A student's work stays in their browser for 30 days, so they can close the lab and carry on from where they were. When this is off, closing the tab loses their place.",
  shared:
    "On a shared computer, the next student to open the link sees the last one's work, unless that student removed it.",
};
