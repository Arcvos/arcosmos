// A question's answers, counted for a chart: the same answers as rows, a class's guesses as a
// histogram, the boxes it drew by what they went around. The API gives each distinct first
// answer with how many students gave it (api/src/classroom/results.ts).
import type { CountedAnswer } from "api/rpc";
import type { AnswerData } from "#/components/labs/engine";

/** One kind of answer: a bar or a row of a question's results. */
export interface AnswerRow {
  /** The answer, or the kind of answer it is. */
  label: string;
  count: number;
  right: boolean;
  /** The answers of this kind as given, the commonest first, where the label doesn't say them. */
  examples: { answer: string; count: number }[];
  /** The boxes drawn, for a box task. */
  boxes: { box: Box; count: number }[];
}

export type Box = NonNullable<AnswerData["box"]>;

/** An answer's data as the engine wrote it (AnswerData): the API keeps it without reading it. */
export function dataOf(answer: Pick<CountedAnswer, "data">): AnswerData {
  const data = (answer.data ?? {}) as Record<string, unknown>;
  const number = (value: unknown) => (typeof value === "number" ? value : undefined);
  const box = data.box as Record<string, unknown> | undefined;
  const corners = box && [box.x0, box.x1, box.y0, box.y1].map(number);
  return {
    value: number(data.value),
    actual: number(data.actual),
    group: typeof data.group === "string" ? data.group : undefined,
    box: corners?.every((c) => c !== undefined)
      ? { x0: corners[0]!, x1: corners[1]!, y0: corners[2]!, y1: corners[3]! }
      : undefined,
  };
}

/** An answer as given. The engine writes a number and its unit apart, "50 %" among them. */
export const answerText = ({ answer }: Pick<CountedAnswer, "answer">) => answer.replace(/ %$/, "%");

export const totalOf = (counted: { count: number }[]) =>
  counted.reduce((sum, { count }) => sum + count, 0);

/** The right answers first, then the rest by how many gave them. */
const inOrder = (a: AnswerRow, b: AnswerRow) =>
  Number(b.right) - Number(a.right) || b.count - a.count || a.label.localeCompare(b.label);

/**
 * Answers as rows, like ones together: by the kind the lab gave them, else by what they say.
 * A number's right answers are one row, `together`, since they differ only in their rounding.
 */
export function rowsOf(answers: CountedAnswer[], together?: string): AnswerRow[] {
  const rows = new Map<string, AnswerRow>();
  for (const answer of answers) {
    const { group, box } = dataOf(answer);
    const right = answer.verdict === "correct";
    const text = answerText(answer);
    const label = right && together ? together : (group ?? text);
    const key = `${right} ${label}`;
    let row = rows.get(key);
    if (!row) rows.set(key, (row = { label, count: 0, right, examples: [], boxes: [] }));
    row.count += answer.count;
    if (box) row.boxes.push({ box, count: answer.count });
    else if (!label.includes(text)) {
      const same = row.examples.find((e) => e.answer === text);
      if (same) same.count += answer.count;
      else row.examples.push({ answer: text, count: answer.count });
    }
  }
  for (const row of rows.values()) row.examples.sort((a, b) => b.count - a.count);
  return [...rows.values()].sort(inOrder);
}

/**
 * A choice's options in the order students saw them, chosen or not. An answer that is no
 * longer an option, as one reworded since, comes after them.
 */
export function optionRows(
  question: { options: string[]; answer: number },
  answers: CountedAnswer[],
): AnswerRow[] {
  const given = rowsOf(answers);
  const options = question.options.map((label, i) => ({
    label,
    count: totalOf(given.filter((row) => row.label === label)),
    right: i === question.answer,
    examples: [],
    boxes: [],
  }));
  return [...options, ...given.filter((row) => !question.options.includes(row.label))];
}

/** The numbers typed, each with how many typed it. */
export function numbersOf(answers: CountedAnswer[]) {
  return answers.flatMap((answer) => {
    const { value } = dataOf(answer);
    return value !== undefined && Number.isFinite(value) ? [{ value, count: answer.count }] : [];
  });
}

/** The middle of some counted numbers: as many lie above it as below. Null for none. */
export function medianOf(numbers: { value: number; count: number }[]): number | null {
  const total = totalOf(numbers);
  if (total === 0) return null;
  const sorted = [...numbers].sort((a, b) => a.value - b.value);
  /** The nth number, from 0, each as often as it was typed. */
  const nth = (n: number) => {
    let seen = 0;
    return sorted.find(({ count }) => (seen += count) > n)!.value;
  };
  return (nth(Math.floor((total - 1) / 2)) + nth(Math.floor(total / 2))) / 2;
}

/**
 * The instrument's own number, which the answers were compared with: the middle of them,
 * where the data changed as a class answered. Null without one.
 */
export function actualOf(answers: CountedAnswer[]): number | null {
  return medianOf(actuals(answers));
}

const actuals = (answers: CountedAnswer[]) =>
  answers.flatMap((answer) => {
    const { actual } = dataOf(answer);
    return actual === undefined ? [] : [{ value: actual, count: answer.count }];
  });

/** Whether every answer was compared with about one number, as it is unless students pick their own star. */
export function oneActual(answers: CountedAnswer[]) {
  const all = actuals(answers).map(({ value }) => value);
  return all.length > 0 && Math.max(...all) - Math.min(...all) <= 0.01 * Math.abs(all[0]);
}

/** A histogram: how many numbers lie between each edge and the next. */
export interface Histogram {
  /** One more than there are bars, lowest first. */
  edges: number[];
  counts: number[];
  /** Each edge is so many times the last, for numbers of very different sizes. */
  log: boolean;
}

/** No more bars than this: each is wide enough to point at on a phone. */
const MOST_BARS = 12;
/** Numbers this many times apart go on a scale of multiples. */
const WIDE = 50;

/** Round steps of a linear scale, and the round numbers in each tenfold of a scale of multiples. */
const STEPS = [1, 2, 5, 10];
const MULTIPLES = [[1, 2, 5], [1, 3], [1]];

/** Written out to the 12 digits that matter, so 0.30000000000000004 is 0.3. */
const tidy = (n: number) => Number(n.toPrecision(12));

/**
 * Bars for some numbers, with round edges: percentages from 0 to 100 in tens, others over
 * their own range and `actual`'s. Null for none.
 */
export function histogram(
  numbers: { value: number; count: number }[],
  { unit, actual }: { unit: string; actual: number | null },
): Histogram | null {
  if (numbers.length === 0) return null;
  const all = numbers.map(({ value }) => value).concat(actual ?? []);
  const low = Math.min(...all);
  const high = Math.max(...all);
  const percents = unit === "%" && low >= 0 && high <= 100;
  const log = !percents && low > 0 && high / low > WIDE;
  const edges = percents
    ? Array.from({ length: 11 }, (_, i) => i * 10)
    : log
      ? multiples(low, high)
      : evenly(low, high);
  const counts = Array.from({ length: edges.length - 1 }, () => 0);
  for (const { value, count } of numbers) {
    // An edge is in the bar above it, but for the last, which has none.
    const above = edges.findIndex((edge) => edge > value);
    counts[above < 0 ? counts.length - 1 : Math.max(0, above - 1)] += count;
  }
  return { edges, counts, log };
}

function evenly(low: number, high: number) {
  const span = high - low || Math.abs(high) || 1;
  const power = 10 ** Math.floor(Math.log10(span / (MOST_BARS - 2)));
  const step = STEPS.map((s) => s * power).find((s) => s * (MOST_BARS - 2) >= span * (1 - 1e-9))!;
  const from = Math.floor(low / step + 1e-9);
  const to = Math.max(from + 1, Math.ceil(high / step - 1e-9));
  return Array.from({ length: to - from + 1 }, (_, i) => tidy((from + i) * step));
}

function multiples(low: number, high: number) {
  const from = Math.floor(Math.log10(low));
  const to = Math.ceil(Math.log10(high));
  const between = (marks: number[], every = 1) => {
    const edges: number[] = [];
    for (let power = from; power <= to + every; power += every) {
      for (const mark of marks) edges.push(tidy(mark * 10 ** power));
    }
    // From the last edge at or under the lowest to the first at or over the highest.
    const first = lastUpTo(edges, low * (1 + 1e-9));
    const last = edges.findIndex((edge) => edge >= high * (1 - 1e-9));
    return edges.slice(first, last + 1);
  };
  for (const marks of MULTIPLES) {
    const edges = between(marks);
    if (edges.length - 1 <= MOST_BARS) return edges;
  }
  return between([1], Math.ceil((to - from) / MOST_BARS));
}

/** The last of some rising edges that isn't past a number, or -1. */
const lastUpTo = (edges: number[], value: number) =>
  edges.filter((edge) => edge <= value).length - 1;

/** How far along a histogram a number is, from 0 at its first edge to 1 at its last. */
export function placeIn({ edges, log }: Histogram, value: number) {
  const scale = log ? Math.log10 : (n: number) => n;
  // Bars are as wide as each other, whatever each spans: a place is its bar's, and its share of it.
  const bars = edges.length - 1;
  const bar = Math.min(bars - 1, Math.max(0, lastUpTo(edges, value)));
  const share = (scale(value) - scale(edges[bar])) / (scale(edges[bar + 1]) - scale(edges[bar]));
  return Math.min(1, Math.max(0, (bar + share) / bars));
}

/** An edge as an axis writes it: "0.5", "200", "10K", "40T". */
export function edgeText(edge: number) {
  return edge.toLocaleString("en-US", {
    maximumSignificantDigits: 6,
    notation: Math.abs(edge) >= 10_000 ? "compact" : "standard",
  });
}
