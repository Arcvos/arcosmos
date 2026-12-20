// The lab engine: what an activity is made of, and how an answer is checked. An activity is
// a list of steps; each sets its instrument (the H-R diagram, say), says what to look at, and
// asks one question, or none (`look`). It knows no instrument: `S` is what an instrument shows when a question
// is answered (its "situation"), and `D` the state a step puts it in. An instrument says
// what those are, and adds its own kinds of task (components/apps/hr/lab.ts).
//
// Every answer that can be checked is checked against the situation, never against a number
// written in an activity, so new data can't make a step wrong.

/**
 * What an answer is beyond its words, so a professor's results can count it with the answers
 * like it and draw it (components/classroom/). A lab on its own does nothing with it.
 */
export interface AnswerData {
  /** A number typed. */
  value?: number;
  /** The instrument's own number, which it was compared with. */
  actual?: number;
  /**
   * The kind of answer it is, as the results list it: "Boxed the giants". For a task, where
   * hardly two students give the same answer but many make the same mistake. One kind is
   * always right or always wrong.
   */
  group?: string;
  /** A box drawn, in the units of the drawing's axes. */
  box?: { x0: number; x1: number; y0: number; y1: number };
}

/** An answer, as given and as it came out. */
export interface Checked {
  answer: string;
  /** `revealed` is a prediction shown beside the data; `recorded` is writing, not marked. */
  verdict: "correct" | "incorrect" | "revealed" | "recorded";
  feedback: string;
  data?: AnswerData;
}

/** Why there is nothing to check yet: no box drawn, nothing typed. */
export interface Problem {
  problem: string;
}

/** A question with something to answer. */
export type Asked<S> =
  | { kind: "choice"; ask: string; options: string[]; answer: number }
  /** A guess made before looking, then shown beside the data's own number. Not marked. */
  | {
      kind: "predict";
      ask: string;
      unit: string;
      actual: (s: S) => { value: number; text: string };
      /**
       * What to say in place of the data's number, for a prediction the next step answers on
       * the drawing: "Press Next to fly there." That step's text should give the number.
       */
      later?: string;
    }
  /** A number worked out from the instrument, right within `tolerance` (a fraction of it). */
  | {
      kind: "number";
      ask: string;
      unit: string;
      /** Null while the page lacks what the answer is worked out from. */
      expected: (s: S) => number | null;
      /** What to do then. */
      missing: string;
      tolerance: number;
    }
  /** Something done on the instrument itself, which the instrument checks: a box drawn, a star picked. */
  | {
      kind: "task";
      ask: string;
      /** The button that checks it: "Check my box". */
      submit: string;
      /** A tool of the instrument's to offer beside it, by name (LabStep's `tools`). */
      tool?: string;
      check: (s: S) => Checked | Problem;
    }
  /** A few sentences, kept for the report and not marked. */
  | { kind: "text"; ask: string };

/** What a step asks, or nothing: `look` is a step to watch, left out of the answers and the report. */
export type Question<S> = Asked<S> | { kind: "look" };

export interface Step<S, D> {
  /** Its name in the saved answers: unique in its activity, and never reused for another. */
  id: string;
  title: string;
  /**
   * What to look at, a paragraph each. As a function of what the instrument shows, for a
   * question worked out from the page's own numbers.
   */
  prompt: string[] | ((s: S) => string[]);
  /** The instrument as the step opens it. */
  state: D;
  /**
   * Shows the instrument's own counts, for a step that reads one. They're left out
   * otherwise: they would answer most questions, and the step needs the room.
   */
  facts?: boolean;
  /** Shows the instrument's controls, for a step that asks the student to change them. */
  controls?: boolean;
  question: Question<S>;
  /** What the answer shows, given once the step is answered. Empty for a `look`, which has none. */
  explain: string | ((s: S) => string);
  /**
   * The answer in a few words, over `explain`, where the step's words are a headline over the
   * drawing (LabHeadline.tsx): "Rigel is 44 times as wide as Sirius." Under 40 characters fits
   * one line on a laptop.
   */
  answered?: string | ((s: S) => string);
  /** Another page that shows the same thing another way, opened in a new tab. */
  link?: { label: string; href: string };
}

export interface Activity<S, D> {
  id: string;
  title: string;
  /** One sentence on what a student finds out. */
  summary: string;
  /** The sections of the textbook it goes with. */
  sections: string;
  minutes: number;
  steps: Step<S, D>[];
}

/** An activity as a list shows it, without its steps' functions: safe to send anywhere. */
export interface ActivityInfo {
  id: string;
  title: string;
  summary: string;
  sections: string;
  minutes: number;
  steps: number;
}

export function infoOf(activity: Activity<never, unknown>): ActivityInfo {
  const { id, title, summary, sections, minutes, steps } = activity;
  return { id, title, summary, sections, minutes, steps: steps.length };
}

/** The textbook sections an activity goes with, as its pages list them: "Sections 1.4 and 18.3". */
export function sectionsOf({ sections }: Pick<ActivityInfo, "sections">) {
  return `${/[,\s–-]/.test(sections) ? "Sections" : "Section"} ${sections}`;
}

/** A checked answer as it is kept. Kept as text, so the report prints what was seen. */
export interface Outcome extends Checked {
  /** The step's explanation as it read then. Empty while the answer is wrong. */
  explain: string;
  /** How many answers were checked, this one included. */
  attempts: number;
  /** The first answer checked: what a student thought before the lab told them anything. */
  first: Pick<Checked, "answer" | "verdict" | "data">;
}

/** A step's outcome with one more answer checked. */
export function nextOutcome(
  before: Outcome | undefined,
  checked: Omit<Outcome, "attempts" | "first">,
): Outcome {
  const { answer, verdict, data } = checked;
  return {
    ...checked,
    attempts: (before?.attempts ?? 0) + 1,
    first: before?.first ?? { answer, verdict, data },
  };
}

/** A step's paragraphs; none while a step that needs the instrument's numbers lacks them. */
export function promptOf<S, D>(step: Step<S, D>, s: S | null): string[] {
  if (typeof step.prompt !== "function") return step.prompt;
  return s === null ? [] : step.prompt(s);
}

/** Whether a step asks something, rather than only showing it. */
export function asks(step: Step<never, unknown>) {
  return step.question.kind !== "look";
}

/** Whether a step's answer is final: right, or of a kind that isn't marked. */
export function settled(outcome: Outcome | undefined) {
  return outcome !== undefined && outcome.verdict !== "incorrect";
}

/**
 * Where a step is, among its activity's: `index` kept in range, where one past the last
 * step is the report, shown over the last step's instrument.
 */
export function stepAt<S, D>(activity: Activity<S, D>, index: number) {
  const at = Math.max(0, Math.min(Math.trunc(index) || 0, activity.steps.length));
  return {
    index: at,
    /** The step, or null at the report. */
    step: activity.steps[at] ?? null,
    /** The instrument's state there: the step's own, and nothing left from the one before. */
    state: activity.steps[Math.min(at, activity.steps.length - 1)].state,
    /** As a URL names it: from 1, and left out for the first. */
    param: at > 0 ? at + 1 : undefined,
  };
}

/** The words a large number is typed and printed with, largest first. */
const LARGE: [word: string, size: number][] = [
  ["trillion", 1e12],
  ["billion", 1e9],
  ["million", 1e6],
  ["thousand", 1e3],
];

/**
 * A typed number: "93", "93 %", "1,234", "2.5e3", "2.5 × 10^3", "27 million". NaN for anything
 * else.
 */
export function parseNumber(input: string) {
  let text = input.toLowerCase().replaceAll(",", "").replace(/%|\s/g, "");
  const word = LARGE.find(([name]) => text.endsWith(name));
  if (word) text = text.slice(0, -word[0].length);
  text = text.replace(/[x×*]10\^?(?=[+-]?\d+$)/, "e");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(text)) return NaN;
  return Number(text) * (word?.[1] ?? 1);
}

/**
 * A number as feedback prints it: three significant digits, whole above a hundred, in words
 * from a million ("27.2 million").
 */
export function rounded(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const large = LARGE.find(([, size]) => size >= 1e6 && Math.abs(value) >= size);
  if (large) {
    const [word, size] = large;
    return `${(value / size).toLocaleString("en-US", { maximumSignificantDigits: 3 })} ${word}`;
  }
  // Below a hundred, the digits as written: toLocaleString alone keeps three decimal places,
  // so 0.000550 would print as 0.001.
  return Math.abs(value) >= 100
    ? Math.round(value).toLocaleString("en-US")
    : value.toLocaleString("en-US", { maximumSignificantDigits: 3 });
}

/**
 * Checks an answer: the option chosen (its index) or the text typed, against what the
 * instrument shows. Gives a `problem` where there is nothing to check yet.
 */
export function check<S>(
  question: Question<S>,
  input: string | number | null,
  s: S,
): Checked | Problem {
  switch (question.kind) {
    case "choice": {
      if (typeof input !== "number" || !question.options[input]) {
        return { problem: "Choose one of the answers first." };
      }
      const right = input === question.answer;
      return {
        answer: question.options[input],
        verdict: right ? "correct" : "incorrect",
        feedback: right ? "That's right." : "Not that one. Look again, and try another.",
      };
    }
    case "predict": {
      const guess = parseNumber(String(input ?? ""));
      if (Number.isNaN(guess)) return { problem: "Type your prediction as a number first." };
      const actual = question.actual(s);
      const told = question.later ?? `The data gives ${actual.text}.`;
      return {
        answer: `${rounded(guess)} ${question.unit}`,
        verdict: "revealed",
        feedback: `You predicted ${rounded(guess)} ${question.unit}. ${told}`,
        data: { value: guess, actual: actual.value },
      };
    }
    case "number": {
      const expected = question.expected(s);
      if (expected === null) return { problem: question.missing };
      const value = parseNumber(String(input ?? ""));
      if (Number.isNaN(value)) return { problem: "Type your answer as a number first." };
      const right = Math.abs(value - expected) <= question.tolerance * Math.abs(expected);
      return {
        answer: `${rounded(value)} ${question.unit}`,
        verdict: right ? "correct" : "incorrect",
        feedback: right
          ? `That's right: the values on the page give ${rounded(expected)} ${question.unit}.`
          : `Not within ${Math.round(question.tolerance * 100)}% of what the values on the page give. Check the arithmetic, and try again.`,
        data: { value, actual: expected },
      };
    }
    case "task":
      return question.check(s);
    case "text": {
      const text = String(input ?? "").trim();
      if (!text) return { problem: "Write your answer first." };
      return { answer: text, verdict: "recorded", feedback: "Saved for your report." };
    }
    case "look":
      return { problem: "This step has no question." };
  }
}
