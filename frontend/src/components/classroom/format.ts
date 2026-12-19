// How the classroom's pages word things: a class, a due date, a share. Dates are calendar
// days, written the same on the server and in any browser.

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

/** A time in whole minutes, or under one, in seconds: "17 min", "40 s". */
export function timeText(seconds: number) {
  return seconds < 60 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`;
}

/** A number with its unit, as a sentence writes it: "52%", "150 in 1,000". */
export function withUnit(value: string, unit: string) {
  return unit === "%" ? `${value}%` : `${value} ${unit}`.trim();
}
