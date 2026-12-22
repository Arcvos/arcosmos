import { describe, expect, test } from "vite-plus/test";
import { codeOf, studentLink, writtenCode } from "./assignment-codes";

describe("a student link's code", () => {
  test("is read however it was copied", () => {
    for (const text of ["k7qm-r2xd", "K7QM-R2XD", "k7qmr2xd", " k7qm r2xd ", "k7qm–r2xd."]) {
      expect(codeOf(text)).toBe("k7qmr2xd");
    }
  });

  test("is refused when it can't be one", () => {
    for (const text of ["", "k7qm", "k7qm-r2xd-9", "the link"]) expect(codeOf(text)).toBeNull();
  });

  test("is written with a dash, and so in the link, on the labs' host", () => {
    expect(writtenCode("k7qmr2xd")).toBe("k7qm-r2xd");
    for (const origin of ["https://arcosmos.space", "https://labs.arcosmos.space"]) {
      expect(studentLink(origin, "k7qmr2xd")).toBe("https://labs.arcosmos.space/a/k7qm-r2xd");
    }
  });

  test("stays text in a URL's query, where a bare one could be a number", () => {
    // The router reads a search value as JSON.
    expect(JSON.parse("23e45678")).toBe(Infinity);
    expect(() => JSON.parse(writtenCode("23e45678"))).toThrow();
  });
});
