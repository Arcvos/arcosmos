import { describe, expect, test } from "vite-plus/test";
import {
  classLine,
  clockText,
  count,
  dayText,
  isLate,
  momentText,
  percent,
  timeText,
  withUnit,
} from "./format";

describe("the classroom's wording", () => {
  test("names a class, with its section where it has one", () => {
    expect(classLine({ name: "ASTR 102", section: "Section 1" })).toBe("ASTR 102, Section 1");
    expect(classLine({ name: "ASTR 102", section: null })).toBe("ASTR 102");
  });

  test("writes a due date as the day it was picked, in any time zone", () => {
    expect(dayText("2027-02-12")).toBe("Friday, February 12");
    expect(dayText("2027-02-12", "short")).toBe("Fri, Feb 12");
  });

  test("counts things, and gives shares in whole percent", () => {
    expect(count(1, "question")).toBe("1 question");
    expect(count(0, "question")).toBe("0 questions");
    expect(count(1200, "class", "classes")).toBe("1,200 classes");
    expect(percent(7, 17)).toBe("41%");
    expect(percent(0, 0)).toBe("0%");
  });

  test("gives how long something took in the unit that suits it", () => {
    expect(timeText(40)).toBe("40 s");
    expect(timeText(59.7)).toBe("1 min");
    expect(timeText(1020)).toBe("17 min");
    expect(timeText(99 * 60)).toBe("99 min");
    expect(timeText(100 * 60)).toBe("2 hours");
    expect(timeText(5 * 3600)).toBe("5 hours");
    expect(timeText(3 * 86_400)).toBe("3 days");
  });

  test("writes the unit out in a sentence", () => {
    expect(timeText(1, "long")).toBe("1 second");
    expect(timeText(1020, "long")).toBe("17 minutes");
    expect(timeText(5 * 3600, "long")).toBe("5 hours");
  });

  test("writes a moment as the reader's clock has it", () => {
    const finished = "2027-02-12T02:42:10.123Z";
    expect(momentText(finished, "America/New_York")).toBe("Thursday, February 11 at 9:42 PM");
    expect(momentText(finished, "America/New_York", "short")).toBe("Thu, Feb 11, 9:42 PM");
    expect(momentText(finished, "UTC", "short")).toBe("Fri, Feb 12, 2:42 AM");
    expect(clockText(finished, "America/New_York")).toBe("2027-02-11 21:42");
    expect(clockText("2027-02-12T05:07:00Z", "America/New_York")).toBe("2027-02-12 00:07");
  });

  test("calls an answer late once the due date is over where the professor is", () => {
    const due = "2027-02-12";
    // 11:30 PM on the due date in New York, which is the next day in UTC.
    expect(isLate("2027-02-13T04:30:00Z", due, "America/New_York")).toBe(false);
    expect(isLate("2027-02-13T04:30:00Z", due, "UTC")).toBe(true);
    expect(isLate("2027-02-13T05:00:00Z", due, "America/New_York")).toBe(true);
    expect(isLate(null, due, "UTC")).toBe(false);
    expect(isLate("2027-02-13T04:30:00Z", null, "UTC")).toBe(false);
  });

  test("puts a unit after a number, closed up for a percent", () => {
    expect(withUnit("52", "%")).toBe("52%");
    expect(withUnit("150", "in 1,000")).toBe("150 in 1,000");
    expect(withUnit("8", "")).toBe("8");
  });
});
