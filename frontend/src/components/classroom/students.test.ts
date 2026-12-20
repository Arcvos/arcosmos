import { describe, expect, test } from "vite-plus/test";
import type { Student } from "api/rpc";
import { fileName, studentsCsv, typicalSeconds } from "./students";

const student = (overrides: Partial<Student> = {}): Student => ({
  id: "s1",
  first_name: "Maya",
  last_name: "Torres",
  started_at: "2027-02-12T02:25:00Z",
  finished_at: "2027-02-12T02:42:00Z",
  answered: 6,
  marked: 2,
  right_first: 1,
  ...overrides,
});

const unfinished = student({ finished_at: null, answered: 4, marked: 1 });

describe("a class's students", () => {
  test("take the middle time of those who finished", () => {
    const slow = student({ finished_at: "2027-02-12T03:25:00Z" });
    expect(typicalSeconds([student(), unfinished])).toBe(17 * 60);
    expect(typicalSeconds([student(), slow, slow])).toBe(3600);
    expect(typicalSeconds([unfinished])).toBeNull();
  });

  test("download as a row each, by the professor's clock", () => {
    const late = student({
      first_name: "=1+1",
      last_name: "O'Neil, Jr.",
      finished_at: "2027-02-13T06:00:00Z",
    });
    const csv = studentsCsv([student(), unfinished, late], {
      questions: 6,
      dueOn: "2027-02-12",
      timeZone: "America/New_York",
    });
    expect(csv.startsWith("\ufeffLast name,First name,")).toBe(true);
    expect(csv.split("\r\n").slice(1)).toEqual([
      "Torres,Maya,2027-02-11 21:25,2027-02-11 21:42,,6,6,1,2,17.0",
      "Torres,Maya,2027-02-11 21:25,,,4,6,1,1,",
      `"O'Neil, Jr.",'=1+1,2027-02-11 21:25,2027-02-13 01:00,yes,6,6,1,2,1655.0`,
      "",
    ]);
  });

  test("go in a file named for the class and the activity", () => {
    expect(fileName("Étoiles, ASTR 102", "Section 1", "census")).toBe(
      "etoiles-astr-102-section-1-census",
    );
    expect(fileName("ASTR 102", null, "census")).toBe("astr-102-census");
  });
});
