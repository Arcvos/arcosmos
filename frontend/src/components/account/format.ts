// Formats for the account page. It is rendered on the server, which knows neither the
// reader's locale nor their time zone, so numbers and dates use one fixed locale and UTC:
// the server's render and the browser's then match, and usage days are UTC days anyway.

const count = new Intl.NumberFormat("en-US");
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dayLong = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const date = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/** 1,284 */
export const formatCount = (n: number) => count.format(n);

/** `2026-11-18` as Nov 18. */
export const formatDay = (iso: string) => day.format(new Date(`${iso}T00:00:00Z`));

/** `2026-11-18` as Wed, Nov 18. */
export const formatDayLong = (iso: string) => dayLong.format(new Date(`${iso}T00:00:00Z`));

/** A timestamp's date, in UTC: Nov 18, 2026. */
export const formatDate = (iso: string) => date.format(new Date(iso));

/** A timestamp in UTC: Nov 18, 2026, 2:04 PM UTC. */
export const formatDateTime = (iso: string) => `${dateTime.format(new Date(iso))} UTC`;
