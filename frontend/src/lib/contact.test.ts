import { describe, expect, it } from "vite-plus/test";
import {
  CONTACT_LIMITS,
  CONTACT_STARTS,
  contactProblems,
  isContactAbout,
  readContact,
} from "./contact";

const GOOD = { email: "reader@example.org", subject: "Hello", message: "A question.", website: "" };

describe("readContact", () => {
  it("trims every field and keeps the message's own lines", () => {
    expect(
      readContact({
        email: "  reader@example.org ",
        subject: "  Hi  ",
        message: "\n line one\r\nline two\r\n",
        website: "",
      }),
    ).toEqual({
      email: "reader@example.org",
      subject: "Hi",
      message: "line one\nline two",
      website: "",
    });
  });

  it("puts the subject on one line, so it can't start a header of its own", () => {
    expect(readContact({ ...GOOD, subject: "Hi\r\nBcc: someone@example.com" }).subject).toBe(
      "Hi Bcc: someone@example.com",
    );
  });

  it("reads anything that isn't a string as empty", () => {
    expect(readContact({ email: 5, subject: null, message: ["x"] })).toEqual({
      email: "",
      subject: "",
      message: "",
      website: "",
    });
    expect(readContact(undefined)).toEqual({ email: "", subject: "", message: "", website: "" });
  });
});

describe("contactProblems", () => {
  it("finds nothing wrong with a whole message", () => {
    expect(contactProblems(GOOD)).toEqual({});
  });

  it("names each missing field", () => {
    expect(Object.keys(contactProblems(readContact({})))).toEqual(["email", "subject", "message"]);
  });

  it("refuses what isn't an email address", () => {
    for (const email of ["reader", "reader@", "reader@example", "a b@example.org", "@example.org"])
      expect(contactProblems({ ...GOOD, email }).email).toBeDefined();
  });

  it("refuses a field past its limit", () => {
    const long = (n: number) => "x".repeat(n + 1);
    expect(
      contactProblems({ ...GOOD, subject: long(CONTACT_LIMITS.subject) }).subject,
    ).toBeDefined();
    expect(
      contactProblems({ ...GOOD, message: long(CONTACT_LIMITS.message) }).message,
    ).toBeDefined();
    expect(
      contactProblems({ ...GOOD, email: `${long(CONTACT_LIMITS.email)}@example.org` }).email,
    ).toBeDefined();
  });
});

describe("what a link can start the form with", () => {
  it("is a message the form would take once it has an address", () => {
    for (const start of Object.values(CONTACT_STARTS)) {
      expect(contactProblems({ ...GOOD, ...start })).toEqual({});
    }
  });

  it("is only what the list names", () => {
    expect(isContactAbout("pilot")).toBe(true);
    for (const other of ["", "toString", "__proto__", undefined, 3]) {
      expect(isContactAbout(other)).toBe(false);
    }
  });
});
