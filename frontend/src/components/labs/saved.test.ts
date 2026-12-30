import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import type { Outcome } from "./engine";
import {
  EMPTY,
  forgetOld,
  forgetSaved,
  KEEP_DAYS,
  latest,
  moveSaved,
  nextUnsent,
  readSaved,
  runKey,
  withSent,
  writeSaved,
  type Saved,
} from "./saved";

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

describe("a run the browser keeps for every tab", () => {
  const KEY = runKey("hr/census", "k7qm-r2xd");
  const KEPT: Saved = { ...RUN, kept: true };

  /** One browser with two tabs: each has a sessionStorage, and they share the localStorage. */
  function browser() {
    const store = () => {
      const kept = new Map<string, string>();
      return {
        kept,
        get length() {
          return kept.size;
        },
        key: (at: number) => [...kept.keys()][at] ?? null,
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => void kept.set(key, value),
        removeItem: (key: string) => void kept.delete(key),
      };
    };
    const localStorage = store();
    const tabs = [store(), store()];
    const tab = (at: number) => vi.stubGlobal("window", { localStorage, sessionStorage: tabs[at] });
    tab(0);
    return { tab, shared: localStorage.kept, tabs: tabs.map((t) => t.kept) };
  }
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2027-02-01T12:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const days = (n: number) => vi.advanceTimersByTime(n * 86_400_000);

  test("is there in another tab, and after this one is closed", () => {
    const { tab, tabs } = browser();
    writeSaved(KEY, KEPT);
    tab(1);
    expect(readSaved(KEY)).toEqual(KEPT);
    expect(tabs[0].size + tabs[1].size).toBe(0);
  });

  test("isn't there in another tab where the professor hasn't let students finish later", () => {
    const { tab, shared } = browser();
    writeSaved(KEY, RUN);
    expect(shared.size).toBe(0);
    tab(1);
    expect(readSaved(KEY)).toBe(EMPTY);
  });

  test("is forgotten once its days are over, counted from its last change", () => {
    const { shared } = browser();
    writeSaved(KEY, KEPT);
    days(KEEP_DAYS - 1);
    writeSaved(KEY, readSaved(KEY));
    days(KEEP_DAYS - 1);
    forgetOld();
    expect(readSaved(KEY)).toEqual(KEPT);
    days(1);
    expect(readSaved(KEY)).toBe(EMPTY);
    shared.set("another-page's", "{}");
    forgetOld();
    expect([...shared.keys()]).toEqual(["another-page's"]);
  });

  test("leaves the browser when removed", () => {
    const { shared } = browser();
    writeSaved(KEY, KEPT);
    forgetSaved(KEY);
    expect([shared.size, readSaved(KEY)]).toEqual([0, EMPTY]);
  });

  test("follows the professor's choice into the browser and back into a tab", () => {
    const { shared, tab } = browser();
    writeSaved(KEY, RUN);
    expect(moveSaved(KEY, RUN, false)).toBe(RUN);
    expect(moveSaved(KEY, RUN, true)).toEqual(KEPT);
    tab(1);
    expect(readSaved(KEY)).toEqual(KEPT);
    expect(moveSaved(KEY, readSaved(KEY), false)).toEqual(RUN);
    expect([shared.size, readSaved(KEY)]).toEqual([0, RUN]);
  });

  test("never takes the place of another student's", () => {
    const { tab } = browser();
    writeSaved(KEY, { ...KEPT, sitting: "another" });
    tab(1);
    writeSaved(KEY, RUN);
    expect(moveSaved(KEY, RUN, true)).toBe(RUN);
    expect(readSaved(KEY)).toEqual(RUN);
    tab(0);
    expect(readSaved(KEY).sitting).toBe("another");
  });
});

describe("the run a change is made to", () => {
  test("is what's stored, which another tab may have added to", () => {
    const added = { ...RUN, outcomes: { ...RUN.outcomes, reach: outcome(1) } };
    expect(latest(added, RUN)).toEqual({ run: added, replaced: false });
    expect(latest(RUN, null)).toEqual({ run: RUN, replaced: false });
  });

  test("isn't another student's", () => {
    const theirs = { ...RUN, sitting: "another" };
    expect(latest(theirs, RUN)).toEqual({ run: theirs, replaced: true });
  });

  test("is the page's own, in its tab alone, once the stored one is removed", () => {
    expect(latest(EMPTY, { ...RUN, kept: true })).toEqual({ run: RUN, replaced: false });
  });
});

describe("an answer the results have", () => {
  test("is marked on its own sitting, never as fewer tries than they have", () => {
    const { sitting } = RUN;
    expect(withSent(RUN, sitting!, "census", 2).sent).toEqual({ census: 2 });
    expect(withSent({ ...RUN, sent: { census: 3 } }, sitting!, "census", 2).sent).toEqual({
      census: 3,
    });
    expect(withSent(RUN, "another", "census", 2)).toBe(RUN);
  });
});
