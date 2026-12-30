import { describe, expect, it } from "vite-plus/test";
import {
  asks,
  check,
  infoOf,
  nextOutcome,
  parseNumber,
  promptOf,
  rounded,
  sectionsOf,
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

  it("reads a large number in words and in powers of ten", () => {
    expect(parseNumber("27 million")).toBe(27e6);
    expect(parseNumber("2.5 Billion")).toBe(2.5e9);
    expect(parseNumber("29,000 thousand")).toBe(29e6);
    expect(parseNumber("2.7 x 10^7")).toBe(2.7e7);
    expect(parseNumber("2.7×10^7")).toBe(2.7e7);
    expect(parseNumber("1.5 * 10^-2")).toBe(0.015);
    expect(parseNumber("million")).toBeNaN();
    expect(parseNumber("27 zillion")).toBeNaN();
  });
});

describe("printing a number", () => {
  it("keeps three significant digits, and whole numbers above a hundred", () => {
    expect(rounded(1.106)).toBe("1.11");
    expect(rounded(0.0497)).toBe("0.0497");
    // Not cut to three decimal places, as toLocaleString alone would.
    expect(rounded(0.00055)).toBe("0.00055");
    expect(rounded(1234.6)).toBe("1,235");
    expect(rounded(27_184_163)).toBe("27.2 million");
    expect(rounded(4.0175e13)).toBe("40.2 trillion");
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
    // What a class's results draw the guess with.
    expect(result.data).toEqual({ value: 50, actual: 8 });
    expect(problem(question, "lots")).toMatch(/number/);
    // One the next step answers on the drawing keeps the data's number back.
    const held = answer({ ...question, later: "Press Next to see." }, "50");
    expect(held.verdict).toBe("revealed");
    expect(held.feedback).toBe("You predicted 50 %. Press Next to see.");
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
    expect(answer(question, "0.125").data).toEqual({ value: 0.125, actual: 125 });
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
      first: { answer: "", verdict },
    });
    expect(settled(undefined)).toBe(false);
    expect(settled(outcome("incorrect"))).toBe(false);
    expect(settled(outcome("correct"))).toBe(true);
    expect(settled(outcome("revealed"))).toBe(true);
    expect(settled(outcome("recorded"))).toBe(true);
  });
});

describe("a step answered again", () => {
  const checked = (text: string, verdict: Outcome["verdict"], value: number) => ({
    answer: text,
    verdict,
    feedback: "",
    explain: "",
    data: { value },
  });

  it("counts each try, and keeps the first answer beside the latest", () => {
    const first = nextOutcome(undefined, checked("8 mas", "incorrect", 8));
    expect(first).toMatchObject({ answer: "8 mas", attempts: 1 });
    expect(first.first).toEqual({ answer: "8 mas", verdict: "incorrect", data: { value: 8 } });
    const third = nextOutcome(
      nextOutcome(first, checked("80 mas", "incorrect", 80)),
      checked("125 mas", "correct", 125),
    );
    expect(third).toMatchObject({ answer: "125 mas", verdict: "correct", attempts: 3 });
    expect(third.first).toEqual(first.first);
  });
});

describe("an activity's sections", () => {
  it("are one or several", () => {
    expect(sectionsOf({ sections: "18.3" })).toBe("Section 18.3");
    expect(sectionsOf({ sections: "18.1 and 18.4" })).toBe("Sections 18.1 and 18.4");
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

describe("a step to watch, and one with the page's numbers", () => {
  const watched: Activity<Shown, object> = {
    ...ACTIVITY,
    steps: [
      {
        id: "watch",
        title: "Watch",
        prompt: ["Just look."],
        state: {},
        question: { kind: "look" },
        explain: "",
      },
      {
        id: "counted",
        title: "Counted",
        prompt: (s) => [`The page shows ${s.count}.`],
        state: {},
        question: { kind: "text", ask: "Why?" },
        explain: "Because.",
      },
    ],
  };
  const source: ReportSource = { lab: "", about: "", data: "", stepUrl: () => "" };

  it("asks nothing of the first, and waits for the second's numbers", () => {
    const [watch, counted] = watched.steps;
    expect(asks(watch)).toBe(false);
    expect(asks(counted)).toBe(true);
    expect(problem(watch.question, null)).toMatch(/no question/);
    expect(promptOf(watch, null)).toEqual(["Just look."]);
    expect(promptOf(counted, null)).toEqual([]);
    expect(promptOf(counted, SHOWN)).toEqual(["The page shows 8."]);
  });

  it("leaves the first out of the report, and prints the second as the page gave it", () => {
    const html = reportHtml({
      activity: watched,
      situation: SHOWN,
      source,
      outcomes: {},
      date: "December 19, 2026",
    });
    expect(html).not.toContain("Just look.");
    expect(html).toContain("2. Counted");
    expect(html).toContain("The page shows 8.");
    expect(html).toContain("0 of 1 questions answered");
    const key = reportHtml({
      activity: watched,
      source,
      keys: { counted: "Eight." },
      date: "December 19, 2026",
    });
    expect(key).toContain("The page gives this step's text");
    expect(key.match(/Full answer/g)).toHaveLength(1);
  });

  it("gives each step's text by that step's own state, not the report page's", () => {
    const html = reportHtml({
      activity: watched,
      situation: null,
      situationAt: (state) => (state === watched.steps[1].state ? SHOWN : null),
      source,
      outcomes: {},
      date: "December 30, 2026",
    });
    expect(html).toContain("The page shows 8.");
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
          first: { answer: "Right", verdict: "incorrect" },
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
    expect(html).toContain("1 of 2 questions answered");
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
