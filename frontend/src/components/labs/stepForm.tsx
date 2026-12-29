// A step's question as something to fill in: what has been chosen or typed, and checking it.
// Apart from where it's shown, so the step's card (LabStep.tsx) and the headline over a
// drawing (LabHeadline.tsx) ask alike.
import { useId, useRef, useState } from "react";
import { cn } from "cn";
import { toggle } from "#/components/ui/controls";
import { Input } from "#/components/ui/input";
import { Textarea } from "#/components/ui/textarea";
import { check, settled, type Asked, type Outcome, type Step } from "./engine";

/** What a student has put in so far, and what checking it does. */
export interface StepForm {
  /**
   * Names the question, a number's unit and what was wrong, for a screen reader: whoever shows
   * the question and the problem gives them these ids.
   */
  ids: { ask: string; unit: string; problem: string };
  /** The option chosen, by its index. */
  choice: number | null;
  choose: (index: number) => void;
  text: string;
  type: (text: string) => void;
  /** Why there was nothing to check, when they last tried. */
  problem: string | null;
  /** How many times that has been, so the same words again are said again (a React key). */
  problems: number;
  /** Whether there is something to check: an option chosen, or text typed. */
  filled: boolean;
  /** Right, or of a kind that isn't marked. */
  done: boolean;
  /** Closed to changes: settled, but for a written answer, which stays open. */
  locked: boolean;
  /** A written answer taken up again to change it, until it's next saved. */
  editing: boolean;
  edit: () => void;
  /** What the button that checks it says. */
  submitLabel: string;
  /** Checks the answer and records it. Gives whether it was recorded. */
  submit: (event?: React.FormEvent) => boolean;
}

/** One step's form. Key what uses it by the step, so each step's starts empty. */
export function useStepForm<S, D>({
  step,
  question,
  situation,
  outcome,
  onRecord,
}: {
  step: Step<S, D>;
  question: Asked<S>;
  situation: S | null;
  outcome: Outcome | undefined;
  onRecord: (outcome: Omit<Outcome, "attempts" | "first">) => void;
}): StepForm {
  const id = useId();
  const done = settled(outcome);
  const [choice, setChoice] = useState<number | null>(null);
  // Writing can be changed and saved again; it starts from what was saved.
  const [text, setText] = useState(question.kind === "text" ? (outcome?.answer ?? "") : "");
  const [problem, setProblem] = useState<string | null>(null);
  const [problems, setProblems] = useState(0);
  const [editing, setEditing] = useState(false);

  function submit(event?: React.FormEvent) {
    event?.preventDefault();
    setProblems((n) => n + 1);
    if (situation === null) {
      setProblem("The page is still loading. Try again in a moment.");
      return false;
    }
    const checked = check(question, question.kind === "choice" ? choice : text, situation);
    if ("problem" in checked) {
      setProblem(checked.problem);
      return false;
    }
    setProblem(null);
    setEditing(false);
    onRecord({
      ...checked,
      explain:
        checked.verdict === "incorrect"
          ? ""
          : typeof step.explain === "string"
            ? step.explain
            : step.explain(situation),
    });
    return true;
  }

  return {
    ids: { ask: `${id}-ask`, unit: `${id}-unit`, problem: `${id}-problem` },
    choice,
    choose: (index) => {
      setChoice(index);
      setProblem(null);
    },
    text,
    type: (next) => {
      setText(next);
      setProblem(null);
    },
    problem,
    problems,
    filled: question.kind === "choice" ? choice !== null : text.trim() !== "",
    done,
    // A written answer stays open to changes; every other kind closes once it's settled.
    locked: done && question.kind !== "text",
    editing,
    edit: () => setEditing(true),
    submitLabel: submitLabelOf(question, outcome),
    submit,
  };
}

function submitLabelOf(question: Asked<never>, outcome: Outcome | undefined) {
  switch (question.kind) {
    case "predict":
      return question.later ? "Save my prediction" : "Reveal";
    case "text":
      return outcome ? "Save again" : "Save";
    case "task":
      return question.submit;
    default:
      return "Check";
  }
}

/**
 * Where an answer goes: the options, a number's field, or a box to write in. Nothing for a
 * task, which is done on the instrument. In a `row` it's laid out across a drawing, larger,
 * for a headline; otherwise down a card.
 */
export function AnswerInput<S>({
  question,
  form,
  outcome,
  row = false,
}: {
  question: Asked<S>;
  form: StepForm;
  outcome: Outcome | undefined;
  row?: boolean;
}) {
  const { ids, locked, problem } = form;
  const radios = useRef<(HTMLButtonElement | null)[]>([]);
  if (question.kind === "choice") {
    const { options } = question;
    /** As radio buttons work everywhere: one stop for Tab, and the arrow keys choose. */
    const onKeyDown = (event: React.KeyboardEvent, i: number) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
      if (step === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      event.stopPropagation();
      const next = (i + step + options.length) % options.length;
      form.choose(next);
      radios.current[next]?.focus();
    };
    return (
      <div
        role="radiogroup"
        aria-labelledby={ids.ask}
        aria-describedby={problem ? ids.problem : undefined}
        className={
          row
            ? "grid w-full grid-cols-2 gap-2 md:flex md:w-auto md:flex-wrap md:justify-center"
            : "flex flex-col gap-1.5"
        }
      >
        {options.map((option, i) => {
          const chosen = locked ? outcome?.answer === option : form.choice === i;
          return (
            <button
              key={option}
              ref={(el) => {
                radios.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={chosen}
              disabled={locked}
              tabIndex={i === (form.choice ?? 0) ? 0 : -1}
              onKeyDown={(event) => onKeyDown(event, i)}
              onClick={() => form.choose(i)}
              className={cn(
                toggle(chosen),
                "h-auto min-h-9.5 justify-start py-2 text-left leading-snug whitespace-normal disabled:opacity-100",
                row && "min-h-11 px-4 text-sm md:text-base",
                locked && !chosen && "disabled:opacity-70",
              )}
            >
              <span
                className={cn(
                  "size-2 shrink-0 rounded-full border",
                  chosen ? "border-white bg-white" : "border-muted-foreground",
                )}
              />
              {option}
            </button>
          );
        })}
      </div>
    );
  }
  if (question.kind === "predict" || question.kind === "number") {
    if (locked) return null;
    const name = question.kind === "predict" ? "Your prediction" : "Your answer";
    return (
      <label className={cn("flex items-center gap-2 text-sm", row && "gap-3 md:text-base")}>
        <Input
          value={form.text}
          onChange={(event) => form.type(event.target.value)}
          inputMode="decimal"
          autoComplete="off"
          aria-labelledby={ids.ask}
          aria-describedby={problem ? `${ids.unit} ${ids.problem}` : ids.unit}
          aria-invalid={problem !== null || undefined}
          placeholder={name}
          className={cn("h-10 w-40 font-mono", row && "h-11")}
        />
        <span id={ids.unit} className={row ? "text-foreground/85" : "text-muted-foreground"}>
          {question.unit}
        </span>
      </label>
    );
  }
  if (question.kind === "text") {
    return (
      <Textarea
        value={form.text}
        onChange={(event) => form.type(event.target.value)}
        aria-labelledby={ids.ask}
        aria-describedby={problem ? ids.problem : undefined}
        aria-invalid={problem !== null || undefined}
        placeholder="Your answer"
        maxLength={2000}
        className="min-h-20"
      />
    );
  }
  return null;
}
