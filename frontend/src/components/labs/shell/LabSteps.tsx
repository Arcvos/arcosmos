// The steps of a lab's activity, as one pill along the top: Back, which step this is and its
// title (the page's heading), a segment for each step, and Next. Every step is a link, so
// the way on works before the page has hydrated, and a step opens the same from any link.
import { ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { PageAnchor, type PageLink } from "#/components/labs/LabStep";
import { useLabPiece, useWide } from "./LabFrame";
import { LAB_ROUND, LAB_SURFACE } from "./surface";

/** One step, as the pill shows it. */
export interface StepMark {
  title: string;
  /** Answered, or passed in an activity with nothing to answer: a full segment. */
  done: boolean;
}

/**
 * Where the pill sits from a wider screen up: across the middle of the top, as the scale of
 * the universe has it, or at its right beside full screen, over a chart whose top left
 * holds data (the H–R diagram).
 */
export type StepsPlace = "center" | "right";

const PLACES: Record<StepsPlace, string> = {
  center:
    "md:left-1/2 md:right-auto md:w-[min(45rem,calc(100%-2*var(--lab-side)))] md:-translate-x-1/2",
  right: "md:left-auto md:right-[4.5rem] md:w-[min(33rem,calc(100%-13rem))]",
};

/**
 * The steps pill. On a phone it runs across the top beside the way out, and reserves the
 * top: the drawing is drawn below it.
 */
export function LabSteps({
  steps,
  index,
  link,
  place = "center",
  finish,
  after,
  noun = "Step",
}: {
  steps: StepMark[];
  /** The step shown, from 0; one past the last for the page `after` names. */
  index: number;
  /** The page of the step at an index. */
  link: (index: number) => PageLink;
  place?: StepsPlace;
  /** Where Next goes from the last step, and what it says there ("Finish"). None: no Next. */
  finish?: { link: PageLink; label: string };
  /**
   * The page after the last step, such as an activity's report, where `finish` leads: what
   * the pill says there in place of a step's number and title. It has no Next.
   */
  after?: { eyebrow: string; title: string };
  /** What a step is called. */
  noun?: string;
}) {
  const wide = useWide();
  const piece = useLabPiece(wide ? null : "top");
  const step = index < steps.length ? steps[index] : null;
  const last = index === steps.length - 1;
  const next = !step ? null : last ? (finish ?? null) : { link: link(index + 1), label: "Next" };
  const nextLabel = last
    ? finish?.label
    : step
      ? `Next: ${noun.toLowerCase()} ${index + 2}, ${steps[index + 1].title}`
      : undefined;
  return (
    <nav
      ref={piece}
      aria-label={`${noun}s`}
      data-place={place}
      className={cn(
        LAB_SURFACE,
        "absolute top-3 right-2 left-15 z-20 flex h-13 items-center gap-2.5 rounded-full p-1 md:top-4 md:h-14 md:gap-3 md:p-1.5",
        PLACES[place],
      )}
    >
      {index > 0 ? (
        <PageAnchor
          link={link(index - 1)}
          aria-label={`Back to ${noun.toLowerCase()} ${index}, ${steps[index - 1].title}`}
          title="Back"
          className={cn(
            LAB_ROUND,
            "border border-foreground/25 text-foreground transition-colors hover:bg-foreground/10",
          )}
        >
          <ChevronLeftIcon className="size-4.5" />
        </PageAnchor>
      ) : (
        <span
          aria-hidden
          className={cn(LAB_ROUND, "border border-foreground/10 text-foreground/25")}
        >
          <ChevronLeftIcon className="size-4.5" />
        </span>
      )}

      <div className="flex min-w-0 flex-1 flex-col gap-1 md:gap-1.5">
        <div className="flex min-w-0 flex-col md:flex-row md:items-baseline md:gap-2.5">
          <span className="shrink-0 font-mono text-2xs tracking-[0.12em] text-nebula-soft uppercase md:text-2xs">
            {step ? `${noun} ${index + 1} of ${steps.length}` : after?.eyebrow}
          </span>
          <h1 className="truncate text-xs leading-tight font-semibold md:text-sm">
            {step ? step.title : after?.title}
          </h1>
        </div>
        <ol
          className="grid gap-0.5 md:gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
        >
          {steps.map((s, i) => (
            <li key={`${i}-${s.title}`}>
              <PageAnchor
                link={link(i)}
                aria-label={`${noun} ${i + 1}: ${s.title}${s.done ? ", done" : ""}`}
                aria-current={i === index ? "step" : undefined}
                title={`${i + 1}. ${s.title}`}
                // A taller target than the segment drawn.
                className="group/segment -my-2.5 flex h-6 items-center outline-none"
              >
                <span
                  className={cn(
                    "block w-full rounded-full transition-colors group-hover/segment:bg-nebula-soft/70 group-focus-visible/segment:ring-2 group-focus-visible/segment:ring-ring",
                    // Told apart by more than color: this step's is thicker, a done one's full.
                    i === index
                      ? "h-1.5 bg-nebula-soft md:h-2"
                      : s.done
                        ? "h-[3px] bg-nebula md:h-1"
                        : "h-[3px] border border-foreground/45 md:h-1",
                  )}
                />
              </PageAnchor>
            </li>
          ))}
        </ol>
      </div>

      {next ? (
        <PageAnchor
          link={next.link}
          aria-label={nextLabel}
          className={cn(
            LAB_ROUND,
            "bg-nebula font-semibold text-white transition-colors hover:bg-nebula/85 md:w-auto md:gap-2 md:px-[1.125rem] md:text-md",
          )}
        >
          <span className="hidden md:inline">{next.label}</span>
          <ChevronRightIcon className="size-4.5 md:hidden" />
          <ArrowRightIcon className="hidden size-4 md:block" />
        </PageAnchor>
      ) : (
        <span aria-hidden className="w-1 shrink-0" />
      )}
    </nav>
  );
}
