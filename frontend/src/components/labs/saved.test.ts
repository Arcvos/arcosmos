import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import type { Outcome } from "./engine";
import { EMPTY, nextUnsent, readSaved, runKey, writeSaved, type Saved } from "./saved";

/** A tab's sessionStorage, or one that refuses everything, as with cookies blocked. */
function storage(works: boolean) {
  const kept = new Map<string, string>();
  const refuse = () => {
    throw new Error("The operation is insecure.");
  };
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: works ? (key: string) => kept.get(key) ?? null : refuse,
      setItem: works ? (key: string, value: string) => void kept.set(key, value) : refuse,
    },
  });
  return kept;
}

const outcome = (attempts: number, answer = "Upper left"): Outcome => ({
  answer,
  verdict: "correct",
  feedback: "That's right.",
  explain: "Because.",
  attempts,
  first: { answer: "Lower left", verdict: "incorrect" },
});

const RUN: Saved = {
  student: "Ada",
  outcomes: { census: outcome(2) },
  sitting: "5a9d0f4e-0b0e-4c7e-8f0a-3f9a51a7d001",
  sent: { census: 1 },
};

describe("where a run is kept", () => {
  test("a class's answers never mix with another's, nor with the activity done alone", () => {
    expect(runKey("hr/census", null)).toBe("arcosmos.lab.hr/census");
    expect(runKey("hr/census", "k7qmr2xd")).toBe("arcosmos.lab.hr/census@k7qmr2xd");
  });
});

describe("a saved run", () => {
  let kept: Map<string, string>;
  beforeEach(() => {
    kept = storage(true);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("reads back as it was written", () => {
    writeSaved("run", RUN);
    expect(readSaved("run")).toEqual(RUN);
    expect(readSaved("another")).toBe(EMPTY);
    const named = { ...RUN, name: { first: "Ada", last: "Lovelace" } };
    writeSaved("named", named);
    expect(readSaved("named")).toEqual(named);
  });

  test("starts empty where what's stored isn't ours", () => {
    for (const text of ["not json", "null", "7", '{"student":"Ada"}', '{"outcomes":null}']) {
      kept.set("run", text);
      expect(readSaved("run")).toBe(EMPTY);
    }
  });

  test("gives an answer from before first answers were kept its own as the first", () => {
    const { first: _, ...old } = outcome(1);
    kept.set("run", JSON.stringify({ student: "", outcomes: { census: old } }));
    expect(readSaved("run").outcomes.census.first).toEqual({
      answer: "Upper left",
      verdict: "correct",
    });
  });

  test("is kept in the page where the browser stores nothing", () => {
    storage(false);
    writeSaved("blocked", RUN);
    expect(readSaved("blocked")).toBe(RUN);
    // Once it can be stored, it is, and the page's copy isn't read again.
    const working = storage(true);
    writeSaved("blocked", { ...RUN, student: "Grace" });
    expect(working.get("blocked")).toContain("Grace");
    expect(readSaved("blocked").student).toBe("Grace");
  });
});

describe("what is left to send", () => {
  test("is the first step answered more times than the results know of", () => {
    expect(nextUnsent(RUN)).toEqual({ step: "census", outcome: RUN.outcomes.census });
    const two = { ...RUN, outcomes: { ...RUN.outcomes, reach: outcome(1) } };
    expect(nextUnsent({ ...two, sent: { census: 2 } })?.step).toBe("reach");
    expect(nextUnsent({ ...two, sent: { census: 2, reach: 1 } })).toBeNull();
  });

  test("is nothing without a sitting: a lab on its own sends no answers", () => {
    const { sitting: _, ...alone } = RUN;
    expect(nextUnsent(alone)).toBeNull();
    expect(nextUnsent(EMPTY)).toBeNull();
  });
});
