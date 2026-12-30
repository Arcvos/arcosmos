import { describe, expect, test, vi } from "vite-plus/test";
import type { Assignment, LabClass, StepSummary } from "api/rpc";
import type { Lab } from "#/lib/labs";
import { assignedActivity, creditAdvice, mostMissed, questionsOf, worthGoingOver } from "./insight";

// The labs are in a private repo's checkout, so the registry here holds one of the test's own.
vi.mock("#/lib/labs", () => {
  const question = { kind: "text", ask: "What do you see?" };
  const step = (id: string, title: string, asked: object = question) => ({
    id,
    title,
    prompt: ["Look."],
    state: {},
    question: asked,
    explain: "",
  });
  const activity = {
    id: "census",
    title: "A census",
    steps: [
      step("look", "Only look", { kind: "look" }),
      step("count", "Count them"),
      step("giants", "Find the giants"),
    ],
  };
  const lab = { id: "hr", activities: [activity] };
  return {
    labOf: (id: string) => (id === lab.id ? lab : null),
    activityOf: (of: Lab, id: string) => of.activities.find((a) => a.id === id) ?? null,
  };
});

const summary = (step: string, marked: number, right_first: number): StepSummary => ({
  step,
  answered: marked,
  marked,
  right_first,
  right_in_the_end: marked,
  typical_tries: 1,
  missed: null,
});

const assigned = (overrides: Partial<Assignment> = {}): Assignment => ({
  id: "a1",
  class_id: "c1",
  code: "k7qmr2xd",
  lab: "hr",
  activity: "census",
  due_on: "2027-02-12",
  finish_later: false,
  closed_at: null,
  created_at: "2027-02-01T15:00:00Z",
  opened: 20,
  finished: 18,
  typical_seconds: 1020,
  steps: [summary("count", 20, 15), summary("giants", 18, 8)],
  ...overrides,
});

const classOf = (...assignments: Assignment[]): LabClass => ({
  id: "c1",
  name: "Stars and Galaxies",
  section: null,
  names: false,
  named: 0,
  created_at: "2027-01-10T15:00:00Z",
  assignments,
});

describe("an assignment's questions", () => {
  test("are its steps that ask something, numbered among all its steps", () => {
    const found = assignedActivity(assigned());
    expect(questionsOf(found!.activity).map(({ step, number }) => [number, step.id])).toEqual([
      [2, "count"],
      [3, "giants"],
    ]);
  });

  test("are none where the site no longer has the lab or the activity", () => {
    expect(assignedActivity({ lab: "gone", activity: "census" })).toBeNull();
    expect(assignedActivity({ lab: "hr", activity: "gone" })).toBeNull();
    expect(mostMissed(assigned({ lab: "gone" }))).toBeNull();
  });
});

describe("what to give credit for", () => {
  const asking = (...kinds: string[]) => {
    const { activity } = assignedActivity(assigned())!;
    const steps = kinds.map((kind) => ({ ...activity.steps[1], question: { kind } }));
    return { ...activity, steps } as unknown as typeof activity;
  };

  test("is finishing, with how many questions have no right answer", () => {
    expect(creditAdvice(asking("choice", "predict", "look", "predict", "text", "task"))).toBe(
      "We suggest giving credit for finishing. Three of the five questions are predictions or written answers, and a first try is what a student thought before the lab explained it.",
    );
    expect(creditAdvice(asking("choice", "predict"))).toContain(
      "One of the two questions is a prediction or a written answer, and",
    );
    expect(creditAdvice(asking("text", "predict"))).toContain("All of the questions are");
    expect(creditAdvice(asking("choice", "number"))).toBe(
      "We suggest giving credit for finishing. A first try is what a student thought before the lab explained it.",
    );
  });
});

describe("the question missed most", () => {
  test("is the one with the fewest right first answers, by share", () => {
    // 5 of 20 against 10 of 18.
    expect(mostMissed(assigned())).toMatchObject({
      title: "Find the giants",
      number: 3,
      wrong: 10,
    });
    // Fewer wrong answers, but a larger share.
    const steps = [summary("count", 4, 1), summary("giants", 40, 30)];
    expect(mostMissed(assigned({ steps }))).toMatchObject({ number: 2, wrong: 3 });
  });

  test("is none while nobody has missed one", () => {
    expect(mostMissed(assigned({ steps: [] }))).toBeNull();
    expect(mostMissed(assigned({ steps: [summary("count", 6, 6)] }))).toBeNull();
    // A guess or writing, which isn't marked.
    expect(mostMissed(assigned({ steps: [summary("count", 0, 0)] }))).toBeNull();
  });
});

describe("what's worth going over in class", () => {
  const TODAY = "2027-02-15";
  const over = (...assignments: Assignment[]) => worthGoingOver([classOf(...assignments)], TODAY);

  test("is the question missed by the largest share, whichever class it's in", () => {
    const worse = assigned({ id: "a2", steps: [summary("count", 10, 2)] });
    expect(worthGoingOver([classOf(assigned()), classOf(worse)], TODAY)).toMatchObject({
      assignment: { id: "a2" },
      missed: { number: 2, wrong: 8 },
    });
  });

  test("waits for enough answers, and for enough of them wrong", () => {
    expect(over(assigned({ steps: [summary("count", 4, 0)] }))).toBeNull();
    expect(over(assigned({ steps: [summary("count", 5, 0)] }))).not.toBeNull();
    expect(over(assigned({ steps: [summary("count", 30, 21)] }))).toBeNull();
    expect(over(assigned({ steps: [summary("count", 30, 20)] }))).not.toBeNull();
  });

  test("leaves out what was due over two weeks ago, or made then with no due date", () => {
    expect(over(assigned({ due_on: "2027-02-01" }))).not.toBeNull();
    expect(over(assigned({ due_on: "2027-01-31" }))).toBeNull();
    expect(over(assigned({ due_on: "2027-03-01" }))).not.toBeNull();
    expect(over(assigned({ due_on: null }))).not.toBeNull();
    expect(over(assigned({ due_on: null, created_at: "2027-01-31T15:00:00Z" }))).toBeNull();
  });
});
