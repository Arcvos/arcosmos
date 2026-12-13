import { describe, expect, it } from "vite-plus/test";
import {
  check,
  infoOf,
  parseNumber,
  rounded,
  settled,
  stepAt,
  type Activity,
  type Outcome,
  type Question,
} from "./engine";
import { reportHtml, type ReportSource } from "./report";

/** An instrument that shows one number, and whether a task was done. */
interface Shown {
  count: number;
  done: boolean;
}
type Q = Question<Shown>;

const SHOWN: Shown = { count: 8, done: false };

/** A checked answer, or a failure if there was nothing to check. */
function answer(question: Q, input: string | number | null, s = SHOWN) {
  const result = check(question, input, s);
  if ("problem" in result) throw new Error(result.problem);
  return result;
}

const problem = (question: Q, input: string | number | null, s = SHOWN) => {
  const result = check(question, input, s);
  return "problem" in result ? result.problem : null;
};

const ACTIVITY: Activity<Shown, { zoom?: number }> = {
  id: "sample",
  title: "A sample",
  summary: "What a student finds out.",
  sections: "1.1",
  minutes: 5,
  steps: [
    {
      id: "first",
      title: "First & foremost",
      prompt: ["Look."],
      state: {},
      question: { kind: "choice", ask: "Which?", options: ["<b>Left</b>", "Right"], answer: 0 },
      explain: "Left & only left.",
    },
    {
      id: "second",
      title: "Second",
      prompt: ["Closer."],
      state: { zoom: 2 },
      question: { kind: "text", ask: "Why?" },
      explain: (s) => `There are ${s.count}.`,
    },
  ],
};

describe("reading an answer", () => {
  it("reads a typed number, and nothing else", () => {
    expect(parseNumber("93")).toBe(93);
    expect(parseNumber(" 93.5 % ")).toBe(93.5);
    expect(parseNumber("1,234")).toBe(1234);
    expect(parseNumber("2.5e3")).toBe(2500);
    expect(parseNumber(".5")).toBe(0.5);
    expect(parseNumber("")).toBeNaN();
    expect(parseNumber("about 90")).toBeNaN();
    expect(parseNumber("0x10")).toBeNaN();
  });
});

describe("printing a number", () => {
  it("keeps three significant digits, and whole numbers above a hundred", () => {
    expect(rounded(1.106)).toBe("1.11");
    expect(rounded(0.0497)).toBe("0.0497");
    // Not cut to three decimal places, as toLocaleString alone would.
    expect(rounded(0.00055)).toBe("0.00055");
    expect(rounded(1234.6)).toBe("1,235");
    expect(rounded(Number.NaN)).toBe("—");
  });
});

describe("checking an answer", () => {
  it("marks a choice, and asks for one first", () => {
    const question: Q = { kind: "choice", ask: "?", options: ["a", "b"], answer: 1 };
    expect(answer(question, 1)).toMatchObject({ answer: "b", verdict: "correct" });
    expect(answer(question, 0)).toMatchObject({ answer: "a", verdict: "incorrect" });
    expect(problem(question, null)).toMatch(/Choose/);
    expect(problem(question, 5)).toMatch(/Choose/);
  });

  it("shows a prediction beside the data's number without marking it", () => {
    const question: Q = {
      kind: "predict",
      ask: "?",
      unit: "%",
      actual: (s) => ({ value: s.count, text: `${s.count} stars` }),
    };
    const result = answer(question, "50%");
    expect(result.verdict).toBe("revealed");
    expect(result.answer).toBe("50 %");
    expect(result.feedback).toContain("8 stars");
    expect(problem(question, "lots")).toMatch(/number/);
  });

  it("marks a number within its tolerance of what the page gives", () => {
    const question: Q = {
      kind: "number",
      ask: "?",
      unit: "mas",
      expected: (s) => (s.count > 0 ? 1000 / s.count : null),
      missing: "Pick a star first.",
      tolerance: 0.03,
    };
    expect(problem(question, "125", { count: 0, done: false })).toBe("Pick a star first.");
    expect(answer(question, "125").verdict).toBe("correct");
    expect(answer(question, "128").verdict).toBe("correct");
    expect(answer(question, "0.125").verdict).toBe("incorrect");
    expect(problem(question, "")).toMatch(/number/);
  });

  it("leaves a task to the instrument that set it", () => {
    const question: Q = {
      kind: "task",
      ask: "Do it.",
      submit: "Check",
      check: (s) =>
        s.done
          ? { answer: "Done", verdict: "correct", feedback: "Good." }
          : { problem: "Do it first." },
    };
    expect(problem(question, null)).toBe("Do it first.");
    expect(answer(question, null, { count: 0, done: true }).verdict).toBe("correct");
  });

  it("keeps writing without marking it", () => {
    const question: Q = { kind: "text", ask: "?" };
    expect(answer(question, "  Because.  ")).toMatchObject({
      answer: "Because.",
      verdict: "recorded",
    });
    expect(problem(question, "   ")).toMatch(/Write/);
  });

  it("counts a wrong answer as not settled", () => {
    const outcome = (verdict: Outcome["verdict"]): Outcome => ({
      answer: "",
      verdict,
      feedback: "",
      explain: "",
      attempts: 1,
    });
    expect(settled(undefined)).toBe(false);
    expect(settled(outcome("incorrect"))).toBe(false);
    expect(settled(outcome("correct"))).toBe(true);
    expect(settled(outcome("revealed"))).toBe(true);
    expect(settled(outcome("recorded"))).toBe(true);
  });
});

describe("an activity's steps", () => {
  it("gives each step its own state, and the report the last one's", () => {
    expect(stepAt(ACTIVITY, 0)).toMatchObject({ index: 0, state: {}, param: undefined });
    expect(stepAt(ACTIVITY, 0).step?.id).toBe("first");
    expect(stepAt(ACTIVITY, 1)).toMatchObject({ index: 1, state: { zoom: 2 }, param: 2 });
    // One past the last step: the report.
    expect(stepAt(ACTIVITY, 2)).toMatchObject({
      index: 2,
      step: null,
      state: { zoom: 2 },
      param: 3,
    });
  });

  it("keeps an index in range", () => {
    expect(stepAt(ACTIVITY, -4).index).toBe(0);
    expect(stepAt(ACTIVITY, 99).index).toBe(2);
    expect(stepAt(ACTIVITY, NaN).index).toBe(0);
    expect(stepAt(ACTIVITY, 1.7).index).toBe(1);
  });

  it("describes an activity without its steps", () => {
    expect(infoOf(ACTIVITY)).toEqual({
      id: "sample",
      title: "A sample",
      summary: "What a student finds out.",
      sections: "1.1",
      minutes: 5,
      steps: 2,
    });
  });
});

describe("the report", () => {
  const source: ReportSource = {
    lab: "Sample lab",
    about: "An activity on a sample.",
    data: "Worked out from the page.",
    stepUrl: (index) => `https://arcosmos.space/labs/sample?step=${index + 1}&a=<b>`,
  };

  it("prints a student's answers, escaped, and says what wasn't answered", () => {
    const html = reportHtml({
      activity: ACTIVITY,
      source,
      outcomes: {
        first: {
          answer: "<b>Left</b>",
          verdict: "correct",
          feedback: "That's right.",
          explain: "Left & only left.",
          attempts: 2,
        },
      },
      student: "Ada <Lovelace>",
      date: "November 30, 2026",
    });
    expect(html).toContain("Name: Ada &lt;Lovelace&gt;");
    expect(html).toContain("First &amp; foremost");
    expect(html).not.toContain("<b>Left</b>");
    expect(html).toContain("Left &amp; only left.");
    expect(html).toContain("2 tries");
    expect(html).toContain("1 of 2 steps answered");
    expect(html.match(/Not answered\./g)).toHaveLength(1);
    expect(html).not.toContain("Full answer");
    expect(html).toContain("step=2&amp;a=&lt;b&gt;");
    expect(html).toContain("A sample | Sample lab | Arcosmos");
  });

  it("prints the key: each step's full answer, and no student's", () => {
    const html = reportHtml({
      activity: ACTIVITY,
      source,
      keys: { first: "Left", second: "Because there are eight." },
      date: "November 30, 2026",
    });
    expect(html).toContain("Instructor's key");
    expect(html).toContain("A sample (key)");
    expect(html.match(/Full answer/g)).toHaveLength(2);
    expect(html).toContain("Because there are eight.");
    expect(html).not.toContain("Not answered");
    expect(html).not.toContain("Name:");
  });
});
