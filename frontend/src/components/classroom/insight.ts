// What a class's answers say at a glance: the question an assignment's students missed most,
// and the one most worth going over in class. Worked out from the figures the API counts
// (api/src/classroom/results.ts).
import type { Assignment, LabClass, StepSummary } from "api/rpc";
import { asks } from "#/components/labs/engine";
import { activityOf, labOf, type Lab, type LabActivity } from "#/lib/labs";

/** An assignment's lab and activity, or null where this site no longer has them. */
export function assignedActivity(assignment: { lab: string; activity: string }): {
  lab: Lab;
  activity: LabActivity;
} | null {
  const lab = labOf(assignment.lab);
  const activity = lab && activityOf(lab, assignment.activity);
  return lab && activity ? { lab, activity } : null;
}

/** An activity's steps that ask something, each with its place among all its steps, from 1. */
export function questionsOf(activity: LabActivity) {
  return activity.steps
    .map((step, i) => ({ step, number: i + 1 }))
    .filter(({ step }) => asks(step));
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const inWords = (n: number) => WORDS[n] ?? String(n);

/**
 * What to give credit for, as a professor with a list of names may ask: finishing, since most
 * of what a lab asks has no right answer, or is asked before the lab has said what it is.
 */
export function creditAdvice(activity: LabActivity) {
  const questions = questionsOf(activity);
  const open = questions.filter(({ step }) => ["predict", "text"].includes(step.question.kind));
  const why = "a first try is what a student thought before the lab explained it.";
  const advice = "We suggest giving credit for finishing.";
  if (open.length === 0) return `${advice} A${why.slice(1)}`;
  const some = inWords(open.length);
  const which =
    open.length === questions.length
      ? "All of the questions are predictions or written answers"
      : `${some[0].toUpperCase()}${some.slice(1)} of the ${inWords(questions.length)} questions ${open.length === 1 ? "is a prediction or a written answer" : "are predictions or written answers"}`;
  return `${advice} ${which}, and ${why}`;
}

export interface Missed {
  /** The question's title and its step's number, from 1. */
  title: string;
  number: number;
  summary: StepSummary;
  /** How many of those marked got it wrong at first. */
  wrong: number;
}

/** The question with the fewest right first answers, or null while none was missed. */
export function mostMissed(assignment: Assignment): Missed | null {
  const found = assignedActivity(assignment);
  if (!found) return null;
  let worst: Missed | null = null;
  for (const { step, number } of questionsOf(found.activity)) {
    const summary = assignment.steps.find((s) => s.step === step.id);
    if (!summary || summary.marked === 0) continue;
    const wrong = summary.marked - summary.right_first;
    const share = wrong / summary.marked;
    if (wrong > 0 && (!worst || share > worst.wrong / worst.summary.marked)) {
      worst = { title: step.title, number, summary, wrong };
    }
  }
  return worst;
}

/** Fewer answers than this say more about who answered first than about the class. */
const ENOUGH = 5;
/** Missed by fewer than this, a question isn't worth class time. */
const MANY = 1 / 3;
/** An assignment stays worth bringing up this many days past its due date. */
const RECENT_DAYS = 14;

export interface GoOver {
  class: LabClass;
  assignment: Assignment;
  missed: Missed;
}

/**
 * The question to bring up in class: among the assignments under way or lately due, the one
 * missed by the largest share of those who answered it. Null where nothing stands out.
 */
export function worthGoingOver(classes: LabClass[], today: string): GoOver | null {
  let best: GoOver | null = null;
  for (const of of classes) {
    for (const assignment of of.assignments) {
      const last = assignment.due_on ?? assignment.created_at.slice(0, 10);
      if (Date.parse(today) - Date.parse(last) > RECENT_DAYS * 86_400_000) continue;
      const missed = mostMissed(assignment);
      if (!missed || missed.summary.marked < ENOUGH) continue;
      const share = missed.wrong / missed.summary.marked;
      if (share < MANY) continue;
      if (!best || share > best.missed.wrong / best.missed.summary.marked) {
        best = { class: of, assignment, missed };
      }
    }
  }
  return best;
}
