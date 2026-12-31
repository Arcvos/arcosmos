// A calendar day is text, 2027-02-12, wherever it's kept or sent. A calendar on the page works
// in Dates, at midnight where the reader is. Going through UTC (`new Date("2027-02-12")`,
// `toISOString`) would move the day by one for half the world.

/** The start of a day in the reader's own time zone, or undefined for text that is no day. */
export function dateOfDay(day: string) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!parts) return undefined;
  return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
}

/** The day a Date falls on in the reader's own time zone. */
export function dayOfDate(date: Date) {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
