import { describe, expect, test } from "vite-plus/test";
import { classLine, count, dayText, percent, timeText, withUnit } from "./format";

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

  test("gives a time in minutes, or in seconds under one", () => {
    expect(timeText(40)).toBe("40 s");
    expect(timeText(1020)).toBe("17 min");
  });

  test("puts a unit after a number, closed up for a percent", () => {
    expect(withUnit("52", "%")).toBe("52%");
    expect(withUnit("150", "in 1,000")).toBe("150 in 1,000");
    expect(withUnit("8", "")).toBe("8");
  });
});
