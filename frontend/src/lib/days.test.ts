import { afterEach, describe, expect, it } from "vite-plus/test";
import { dateOfDay, dayOfDate } from "./days";

describe("calendar days", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it.each(["America/Los_Angeles", "UTC", "Pacific/Auckland"])("stay the same day in %s", (tz) => {
    process.env.TZ = tz;
    for (const day of ["2027-01-01", "2027-02-12", "2027-03-14", "2028-02-29", "2027-12-31"]) {
      const date = dateOfDay(day)!;
      expect(date.getDate()).toBe(Number(day.slice(8)));
      expect(dayOfDate(date)).toBe(day);
    }
  });

  it("reads nothing from text that is no day", () => {
    expect(dateOfDay("")).toBeUndefined();
    expect(dateOfDay("Friday")).toBeUndefined();
  });
});
