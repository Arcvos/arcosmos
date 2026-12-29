import { describe, expect, it } from "vite-plus/test";
import { readAnswer, sizeOf } from "./outcome";

const read = (status: number, body: unknown, retryAfter: string | null = null) =>
  readAnswer({
    status,
    retryAfter,
    body: typeof body === "string" ? body : JSON.stringify(body),
  }).outcome;

describe("readAnswer", () => {
  it("reads an object", () => {
    expect(read(200, { data: { canonical_name: "Vega" }, metadata: {} })).toEqual({
      kind: "found",
      name: "Vega",
    });
  });

  it("reads several candidates, and a name nothing matches with or without suggestions", () => {
    const candidates = [{ id: "a", canonical_name: "tau CMa" }];
    expect(
      read(300, { error: { code: "ambiguous_identifier", message: "", details: { candidates } } }),
    ).toEqual({ kind: "ambiguous", candidates });
    const suggestions = [{ id: "b", name: "Betelgeuse" }];
    expect(
      read(404, { error: { code: "not_found", message: "", details: { suggestions } } }),
    ).toEqual({ kind: "unknown", suggestions });
    expect(read(404, { error: { code: "not_found", message: "" } })).toEqual({
      kind: "unknown",
      suggestions: [],
    });
  });

  it("reads a rate limit, with how long to wait when it says", () => {
    const body = { error: { code: "rate_limited", message: "" } };
    expect(read(429, body, "60")).toEqual({ kind: "limited", seconds: 60 });
    expect(read(429, body)).toEqual({ kind: "limited", seconds: null });
    expect(read(429, body, "Tue, 29 Dec 2026 00:00:00 GMT")).toEqual({
      kind: "limited",
      seconds: null,
    });
  });

  it("gives the API's own words for what it refuses or can't do", () => {
    expect(read(400, { error: { code: "invalid_request", message: "Too long." } })).toEqual({
      kind: "invalid",
      message: "Too long.",
    });
    expect(read(503, { error: { code: "unavailable", message: "Down." } })).toEqual({
      kind: "failed",
      message: "Down.",
    });
  });

  it("keeps a body it can't read as text, and never throws", () => {
    for (const body of ["<h1>Bad gateway</h1>", "", "null", "3", "[]"]) {
      const answer = readAnswer({ status: 502, retryAfter: null, body });
      expect(answer.outcome.kind).toBe("failed");
      expect(answer.text).toBe(body);
    }
    expect(read(200, {}).kind).toBe("failed");
    expect(read(404, "Not found").kind).toBe("failed");
  });
});

describe("sizeOf", () => {
  it("counts bytes, not characters", () => {
    expect(sizeOf("é")).toBe("2 bytes");
    expect(sizeOf("x".repeat(35184))).toBe("35 KB");
  });
});
