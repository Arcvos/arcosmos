import { describe, expect, it } from "vite-plus/test";
import { errorCode, ownPath } from "./sign-in";

describe("where the sign-in page goes on to", () => {
  it("keeps a path on this site, with its query", () => {
    for (const path of ["/api-keys", "/classroom/labs?x=1#top", "/labs/hr/census?step=2"]) {
      expect(ownPath(path)).toBe(path);
    }
  });

  it("refuses whatever a browser would read as another origin", () => {
    for (const value of [
      "//evil.example",
      "/\\evil.example",
      "/\t/evil.example",
      "/\n\\evil.example",
      "/.//evil.example",
      "/x/..//evil.example",
      "https://evil.example",
      "javascript:alert(1)",
      "",
      42,
      undefined,
    ]) {
      const path = ownPath(value);
      expect(path, String(value)).toBeUndefined();
    }
  });
});

describe("the error the sign-in page shows", () => {
  it("is a code, never a sentence someone wrote into the address", () => {
    expect(errorCode("account_not_linked")).toBe("account_not_linked");
    expect(errorCode("Your account is locked. Call 555-0100")).toBe("unknown");
    expect(errorCode(undefined)).toBeUndefined();
  });
});
